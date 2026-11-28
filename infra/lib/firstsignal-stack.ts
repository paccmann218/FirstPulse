import * as path from 'path';
import * as fs from 'fs';
import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as nodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as apigw from 'aws-cdk-lib/aws-apigateway';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subs from 'aws-cdk-lib/aws-sns-subscriptions';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as location from 'aws-cdk-lib/aws-location';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as cr from 'aws-cdk-lib/custom-resources';

const ROOT = path.join(__dirname, '..', '..');

interface Team { id: string; name: string; area: string; color: string; center: number[]; polygon: number[][] }

export interface FirstSignalStackProps extends cdk.StackProps {
  stage: string;
  alertEmail?: string;
  vapid: { publicKey: string; privateKey: string };
}

export class FirstSignalStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: FirstSignalStackProps) {
    super(scope, id, props);
    const teams: Team[] = JSON.parse(fs.readFileSync(path.join(ROOT, 'scenario', 'teams.json'), 'utf8')).teams;
    const prefix = `firstsignal-${props.stage}`;

    // ---------- Storage ----------
    const reports = new dynamodb.Table(this, 'Reports', {
      partitionKey: { name: 'reportId', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const subscriptions = new dynamodb.Table(this, 'PushSubscriptions', {
      partitionKey: { name: 'team', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'endpoint', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const media = new s3.Bucket(this, 'Media', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      cors: [{
        allowedMethods: [s3.HttpMethods.PUT, s3.HttpMethods.GET],
        allowedOrigins: ['*'],
        allowedHeaders: ['*'],
      }],
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    // ---------- Alerts ----------
    const alerts = new sns.Topic(this, 'P1Alerts', { displayName: 'FirstSignal P1 alerts' });
    if (props.alertEmail) alerts.addSubscription(new subs.EmailSubscription(props.alertEmail));

    // ---------- Location: rescue-team zones + map key ----------
    const geofences = new location.CfnGeofenceCollection(this, 'TeamZones', {
      collectionName: `${prefix}-team-zones`,
      description: 'Rescue team areas of responsibility',
    });

    const putZones = new cr.AwsCustomResource(this, 'PutTeamZones', {
      onUpdate: {
        service: 'Location',
        action: 'batchPutGeofence',
        parameters: {
          CollectionName: geofences.collectionName,
          Entries: teams.map(t => ({ GeofenceId: t.id, Geometry: { Polygon: [t.polygon] } })),
        },
        physicalResourceId: cr.PhysicalResourceId.of(`${prefix}-zones-${teams.map(t => t.id).join('-')}`),
      },
      policy: cr.AwsCustomResourcePolicy.fromStatements([new iam.PolicyStatement({
        actions: ['geo:BatchPutGeofence'], resources: [geofences.attrArn],
      })]),
      installLatestAwsSdk: false,
    });
    putZones.node.addDependency(geofences);

    const mapKey = new location.CfnAPIKey(this, 'MapKey', {
      keyName: `${prefix}-maps`,
      noExpiry: true,
      restrictions: {
        allowActions: ['geo-maps:GetTile', 'geo-maps:GetStaticMap'],
        allowResources: [`arn:aws:geo-maps:${this.region}::provider/default`],
      },
    });
    // The key value is not a CloudFormation attribute; read it once with DescribeKey.
    const mapKeyValue = new cr.AwsCustomResource(this, 'DescribeMapKey', {
      onUpdate: {
        service: 'Location',
        action: 'describeKey',
        parameters: { KeyName: mapKey.keyName },
        physicalResourceId: cr.PhysicalResourceId.of(`${prefix}-maps-key`),
        outputPaths: ['Key'],
      },
      policy: cr.AwsCustomResourcePolicy.fromStatements([new iam.PolicyStatement({
        actions: ['geo:DescribeKey'], resources: [mapKey.attrArn],
      })]),
      installLatestAwsSdk: false,
    });
    mapKeyValue.node.addDependency(mapKey);

    // ---------- Auth (responders) ----------
    const userPool = new cognito.UserPool(this, 'Responders', {
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      customAttributes: { team: new cognito.StringAttribute({ mutable: true }) },
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });
    const userPoolClient = userPool.addClient('ConsoleClient', {
      authFlows: { userPassword: true },
      generateSecret: false,
      idTokenValidity: cdk.Duration.hours(8),
    });

    // ---------- Compute ----------
    const pyCode = lambda.Code.fromAsset(path.join(ROOT, 'services', 'py'), { exclude: ['__pycache__', '*.pyc', 'tests'] });
    const common = {
      runtime: lambda.Runtime.PYTHON_3_13,
      code: pyCode,
      memorySize: 1024,
      timeout: cdk.Duration.seconds(29),
      environment: {
        REPORTS_TABLE: reports.tableName,
        MEDIA_BUCKET: media.bucketName,
      },
    };

    const intake = new lambda.Function(this, 'Intake', {
      ...common,
      handler: 'intake.handler',
      environment: {
        ...common.environment,
        ALERT_TOPIC_ARN: alerts.topicArn,
        GEOFENCE_COLLECTION: geofences.collectionName,
        TRIAGE_MODEL: 'us.amazon.nova-lite-v1:0',
      },
    });
    reports.grantReadWriteData(intake);
    media.grantReadWrite(intake);
    alerts.grantPublish(intake);
    intake.addToRolePolicy(new iam.PolicyStatement({
      actions: [
        'bedrock:InvokeModel', 'comprehend:DetectDominantLanguage', 'translate:TranslateText',
        'rekognition:DetectLabels', 'rekognition:DetectModerationLabels', 'polly:SynthesizeSpeech',
        'transcribe:StartTranscriptionJob', 'transcribe:GetTranscriptionJob', 'geo-places:ReverseGeocode',
      ],
      resources: ['*'],
    }));
    intake.addToRolePolicy(new iam.PolicyStatement({ actions: ['geo:BatchEvaluateGeofences'], resources: [geofences.attrArn] }));

    const reportsApi = new lambda.Function(this, 'ReportsApi', { ...common, handler: 'reports_api.handler' });
    reports.grantReadWriteData(reportsApi);
    media.grantRead(reportsApi);

    const uploads = new lambda.Function(this, 'Uploads', { ...common, memorySize: 256, handler: 'uploads.handler' });
    media.grantPut(uploads);

    const sitrep = new lambda.Function(this, 'Sitrep', { ...common, handler: 'sitrep.handler' });
    reports.grantReadData(sitrep);
    sitrep.addToRolePolicy(new iam.PolicyStatement({ actions: ['bedrock:InvokeModel'], resources: ['*'] }));

    const pushSubscribe = new lambda.Function(this, 'PushSubscribe', {
      ...common, memorySize: 256, handler: 'push_subscribe.handler',
      environment: { ...common.environment, SUBSCRIPTIONS_TABLE: subscriptions.tableName, TEAM_IDS: teams.map(t => t.id).join(',') },
    });
    subscriptions.grantWriteData(pushSubscribe);

    const notifier = new nodejs.NodejsFunction(this, 'WristNotifier', {
      entry: path.join(ROOT, 'services', 'notifier', 'index.mjs'),
      projectRoot: path.join(ROOT, 'services', 'notifier'),
      depsLockFilePath: path.join(ROOT, 'services', 'notifier', 'package-lock.json'),
      runtime: lambda.Runtime.NODEJS_22_X,
      memorySize: 512,
      timeout: cdk.Duration.seconds(20),
      bundling: {
        format: nodejs.OutputFormat.ESM,
        externalModules: ['@aws-sdk/*'],
        target: 'node22',
        // web-push pulls in CommonJS deps that call require(); give the ESM bundle a real require.
        banner: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);",
      },
      environment: {
        REPORTS_TABLE: reports.tableName,
        SUBSCRIPTIONS_TABLE: subscriptions.tableName,
        VAPID_PUBLIC_KEY: props.vapid.publicKey,
        VAPID_PRIVATE_KEY: props.vapid.privateKey,
        VAPID_SUBJECT: 'mailto:alerts@firstsignal.invalid',
        ALERT_PRIORITIES: 'P1,P2',
      },
    });
    reports.grantReadWriteData(notifier);
    subscriptions.grantReadWriteData(notifier);

    new events.Rule(this, 'GeofenceEnter', {
      eventPattern: {
        source: ['aws.geo'],
        detailType: ['Location Geofence Event'],
        resources: [geofences.attrArn],
        detail: { EventType: ['ENTER'] },
      },
      targets: [new targets.LambdaFunction(notifier)],
    });

    // ---------- API ----------
    const api = new apigw.RestApi(this, 'Api', {
      restApiName: `${prefix}-api`,
      deployOptions: { stageName: 'prod' },
      defaultCorsPreflightOptions: {
        allowOrigins: apigw.Cors.ALL_ORIGINS,
        allowMethods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
        allowHeaders: ['Content-Type', 'Authorization'],
      },
    });
    for (const type of [apigw.ResponseType.DEFAULT_4XX, apigw.ResponseType.DEFAULT_5XX]) {
      api.addGatewayResponse(`Cors${type.responseType}`, {
        type, responseHeaders: { 'Access-Control-Allow-Origin': "'*'", 'Access-Control-Allow-Headers': "'Content-Type,Authorization'" },
      });
    }
    const authorizer = new apigw.CognitoUserPoolsAuthorizer(this, 'ResponderAuth', { cognitoUserPools: [userPool] });
    const authed = { authorizer, authorizationType: apigw.AuthorizationType.COGNITO };

    const reportsRes = api.root.addResource('reports');
    reportsRes.addMethod('POST', new apigw.LambdaIntegration(intake));
    reportsRes.addMethod('GET', new apigw.LambdaIntegration(reportsApi), authed);
    const one = reportsRes.addResource('{id}');
    one.addMethod('GET', new apigw.LambdaIntegration(reportsApi), authed);
    one.addMethod('PATCH', new apigw.LambdaIntegration(reportsApi), authed);
    api.root.addResource('uploads').addMethod('POST', new apigw.LambdaIntegration(uploads));
    api.root.addResource('sitrep').addMethod('POST', new apigw.LambdaIntegration(sitrep), authed);
    api.root.addResource('push').addResource('subscribe').addMethod('POST', new apigw.LambdaIntegration(pushSubscribe), authed);

    // ---------- Web (CloudFront + S3) ----------
    const site = new s3.Bucket(this, 'Site', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });
    const distribution = new cloudfront.Distribution(this, 'Web', {
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(site),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      },
      defaultRootObject: 'index.html',
      errorResponses: [403, 404].map(code => ({ httpStatus: code, responseHttpStatus: 200, responsePagePath: '/index.html' })),
    });

    const webDist = path.join(ROOT, 'web', 'dist');
    if (fs.existsSync(webDist)) {
      new s3deploy.BucketDeployment(this, 'DeployWeb', {
        destinationBucket: site,
        distribution,
        sources: [
          s3deploy.Source.asset(webDist),
          s3deploy.Source.jsonData('config.json', {
            stage: props.stage,
            apiUrl: api.url,
            region: this.region,
            userPoolId: userPool.userPoolId,
            userPoolClientId: userPoolClient.userPoolClientId,
            mapKey: mapKeyValue.getResponseField('Key'),
            vapidPublicKey: props.vapid.publicKey,
            teams,
          }),
        ],
        memoryLimit: 512,
      });
    }

    // ---------- Outputs ----------
    new cdk.CfnOutput(this, 'WebUrl', { value: `https://${distribution.distributionDomainName}` });
    new cdk.CfnOutput(this, 'ApiUrl', { value: api.url });
    new cdk.CfnOutput(this, 'ReportsTable', { value: reports.tableName });
    new cdk.CfnOutput(this, 'MediaBucket', { value: media.bucketName });
    new cdk.CfnOutput(this, 'UserPoolId', { value: userPool.userPoolId });
    new cdk.CfnOutput(this, 'UserPoolClientId', { value: userPoolClient.userPoolClientId });
    new cdk.CfnOutput(this, 'GeofenceCollection', { value: geofences.collectionName });
    new cdk.CfnOutput(this, 'IntakeFunction', { value: intake.functionName });
  }
}
