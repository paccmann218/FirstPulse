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
import { SqsEventSource } from 'aws-cdk-lib/aws-lambda-event-sources';
import * as apigw from 'aws-cdk-lib/aws-apigateway';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subs from 'aws-cdk-lib/aws-sns-subscriptions';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as pipes from 'aws-cdk-lib/aws-pipes';
import * as scheduler from 'aws-cdk-lib/aws-scheduler';
import * as bedrock from 'aws-cdk-lib/aws-bedrock';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as cw from 'aws-cdk-lib/aws-cloudwatch';
import * as cwActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as location from 'aws-cdk-lib/aws-location';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as cr from 'aws-cdk-lib/custom-resources';

const ROOT = path.join(__dirname, '..', '..');
const vtl = (name: string, table: string) =>
  fs.readFileSync(path.join(__dirname, '..', 'vtl', name), 'utf8').replace(/__TABLE__/g, table);

interface Team { id: string; name: string; area: string; color: string; center: number[]; polygon: number[][] }

export interface FirstSignalStackProps extends cdk.StackProps {
  stage: string;
  alertEmail?: string;
  opsEmail?: string;
  vapid: { publicKey: string; privateKey: string };
}

/**
 * FirstSignal v2: storage-first, surge-absorbing intake.
 * Changes vs v1 are driven by the Agent Toolkit Well-Architected review in review/01-before
 * (REL01-BP03, REL04-BP02, REL04-BP04, REL05-BP01, PERF02-BP04, OPS06-BP01, GENSEC04-BP02, ...).
 */
export class FirstSignalStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: FirstSignalStackProps) {
    super(scope, id, props);
    const teams: Team[] = JSON.parse(fs.readFileSync(path.join(ROOT, 'scenario', 'teams.json'), 'utf8')).teams;
    const prefix = `firstsignal-${props.stage}`;

    // ---------- Storage (REL09: PITR, deletion protection, retain) ----------
    const reports = new dynamodb.Table(this, 'Reports', {
      partitionKey: { name: 'reportId', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      stream: dynamodb.StreamViewType.NEW_IMAGE,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    // Time-ordered feed for the console and the re-triage sweep (PERF03-BP04: no full-table scans).
    reports.addGlobalSecondaryIndex({
      indexName: 'byFeed',
      partitionKey: { name: 'feed', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'createdAtMs', type: dynamodb.AttributeType.NUMBER },
    });

    const subscriptions = new dynamodb.Table(this, 'PushSubscriptions', {
      partitionKey: { name: 'team', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'endpoint', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const media = new s3.Bucket(this, 'Media', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      versioned: true,
      cors: [{ allowedMethods: [s3.HttpMethods.PUT, s3.HttpMethods.GET], allowedOrigins: ['*'], allowedHeaders: ['*'] }],
      lifecycleRules: [
        { prefix: 'replies/', expiration: cdk.Duration.days(30) },
        { prefix: 'transcripts/', expiration: cdk.Duration.days(30) },
        { noncurrentVersionExpiration: cdk.Duration.days(30) },
      ],
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    // ---------- Alerts ----------
    const alerts = new sns.Topic(this, 'P1Alerts', { displayName: 'FirstSignal P1 alerts' });
    if (props.alertEmail) alerts.addSubscription(new subs.EmailSubscription(props.alertEmail));
    const opsTopic = new sns.Topic(this, 'OpsAlarms', { displayName: 'FirstSignal ops alarms' });
    if (props.opsEmail) opsTopic.addSubscription(new subs.EmailSubscription(props.opsEmail));

    // ---------- Location ----------
    const geofences = new location.CfnGeofenceCollection(this, 'TeamZones', {
      collectionName: `${prefix}-team-zones`,
      description: 'Rescue team areas of responsibility',
    });
    const putZones = new cr.AwsCustomResource(this, 'PutTeamZones', {
      onUpdate: {
        service: 'Location', action: 'batchPutGeofence',
        parameters: { CollectionName: geofences.collectionName, Entries: teams.map(t => ({ GeofenceId: t.id, Geometry: { Polygon: [t.polygon] } })) },
        physicalResourceId: cr.PhysicalResourceId.of(`${prefix}-zones-${teams.map(t => t.id).join('-')}`),
      },
      policy: cr.AwsCustomResourcePolicy.fromStatements([new iam.PolicyStatement({ actions: ['geo:BatchPutGeofence'], resources: [geofences.attrArn] })]),
      installLatestAwsSdk: false,
    });
    putZones.node.addDependency(geofences);
    const mapKey = new location.CfnAPIKey(this, 'MapKey', {
      keyName: `${prefix}-maps`,
      noExpiry: true,
      restrictions: { allowActions: ['geo-maps:GetTile', 'geo-maps:GetStaticMap'], allowResources: [`arn:aws:geo-maps:${this.region}::provider/default`] },
    });
    const mapKeyValue = new cr.AwsCustomResource(this, 'DescribeMapKey', {
      onUpdate: {
        service: 'Location', action: 'describeKey', parameters: { KeyName: mapKey.keyName },
        physicalResourceId: cr.PhysicalResourceId.of(`${prefix}-maps-key`), outputPaths: ['Key'],
      },
      policy: cr.AwsCustomResourcePolicy.fromStatements([new iam.PolicyStatement({ actions: ['geo:DescribeKey'], resources: [mapKey.attrArn] })]),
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
      authFlows: { userPassword: true }, generateSecret: false, idTokenValidity: cdk.Duration.hours(8),
    });

    // ---------- Guardrail on untrusted citizen input (GENSEC04-BP02) ----------
    const guardrail = new bedrock.CfnGuardrail(this, 'CitizenInputGuardrail', {
      name: `${prefix}-citizen-input`,
      description: 'Detects attempts to manipulate the triage model through public citizen reports',
      blockedInputMessaging: 'This report was held for human review.',
      blockedOutputsMessaging: 'Output withheld.',
      contentPolicyConfig: { filtersConfig: [{ type: 'PROMPT_ATTACK', inputStrength: 'HIGH', outputStrength: 'NONE' }] },
    });
    const guardrailVersion = new bedrock.CfnGuardrailVersion(this, 'CitizenInputGuardrailVersion', {
      guardrailIdentifier: guardrail.attrGuardrailId,
      description: 'v2 launch',
    });

    // ---------- Queue-based load leveling with a priority lane (REL01-BP03, REL04-BP02) ----------
    const lane = (name: string) => {
      const dlq = new sqs.Queue(this, `${name}Dlq`, { retentionPeriod: cdk.Duration.days(14), enforceSSL: true });
      const queue = new sqs.Queue(this, `${name}Lane`, {
        visibilityTimeout: cdk.Duration.seconds(600),
        retentionPeriod: cdk.Duration.days(4),
        enforceSSL: true,
        deadLetterQueue: { queue: dlq, maxReceiveCount: 5 },
      });
      return { queue, dlq };
    };
    const critical = lane('Critical');
    const standard = lane('Standard');
    const pipeDlq = new sqs.Queue(this, 'IntakePipeDlq', { retentionPeriod: cdk.Duration.days(14), enforceSSL: true });

    const pipeRole = new iam.Role(this, 'IntakePipeRole', { assumedBy: new iam.ServicePrincipal('pipes.amazonaws.com') });
    reports.grantStreamRead(pipeRole);
    for (const q of [critical.queue, standard.queue, pipeDlq]) q.grantSendMessages(pipeRole);
    for (const [laneName, q] of [['critical', critical.queue], ['standard', standard.queue]] as const) {
      new pipes.CfnPipe(this, `IntakePipe-${laneName}`, {
        name: `${prefix}-intake-${laneName}`,
        roleArn: pipeRole.roleArn,
        source: reports.tableStreamArn!,
        sourceParameters: {
          dynamoDbStreamParameters: {
            startingPosition: 'LATEST', batchSize: 10, maximumBatchingWindowInSeconds: 1,
            maximumRetryAttempts: 10, deadLetterConfig: { arn: pipeDlq.queueArn },
          },
          filterCriteria: { filters: [{ pattern: JSON.stringify({ eventName: ['INSERT'], dynamodb: { NewImage: { lane: { S: [laneName] } } } }) }] },
        },
        target: q.queueArn,
        targetParameters: { inputTemplate: `{"reportId": "<$.dynamodb.Keys.reportId.S>", "lane": "${laneName}"}` },
      });
    }

    // ---------- Compute ----------
    const pyCode = lambda.Code.fromAsset(path.join(ROOT, 'services', 'py'), { exclude: ['__pycache__', '*.pyc', 'tests', 'intake.py'] });
    const fn = (id: string, props: Partial<lambda.FunctionProps> & { handler: string }) => {
      const logGroup = new logs.LogGroup(this, `${id}Logs`, { retention: logs.RetentionDays.ONE_MONTH, removalPolicy: cdk.RemovalPolicy.DESTROY });
      return new lambda.Function(this, id, {
        runtime: lambda.Runtime.PYTHON_3_13,
        architecture: lambda.Architecture.ARM_64,
        code: pyCode,
        memorySize: 1024,
        timeout: cdk.Duration.seconds(29),
        tracing: lambda.Tracing.ACTIVE,
        logGroup,
        ...props,
        environment: { REPORTS_TABLE: reports.tableName, MEDIA_BUCKET: media.bucketName, ...(props.environment ?? {}) },
      });
    };
    const novaArns = ['amazon.nova-lite-v1:0', 'amazon.nova-micro-v1:0', 'amazon.nova-pro-v1:0'].flatMap(m => [
      `arn:aws:bedrock:${this.region}:${this.account}:inference-profile/us.${m}`,
      `arn:aws:bedrock:*::foundation-model/${m}`,
    ]);

    const worker = fn('TriageWorker', {
      handler: 'worker.handler',
      timeout: cdk.Duration.seconds(90),
      environment: {
        ALERT_TOPIC_ARN: alerts.topicArn,
        GEOFENCE_COLLECTION: geofences.collectionName,
        TRIAGE_MODEL: 'us.amazon.nova-lite-v1:0',
        FALLBACK_MODEL: 'us.amazon.nova-micro-v1:0',
        LANGUAGE_MODEL: 'us.amazon.nova-micro-v1:0',
        GUARDRAIL_ID: guardrail.attrGuardrailId,
        GUARDRAIL_VERSION: guardrailVersion.attrVersion,
        BEDROCK_MAX_ATTEMPTS: '4',
      },
    });
    reports.grantReadWriteData(worker);
    media.grantReadWrite(worker);
    alerts.grantPublish(worker);
    worker.addToRolePolicy(new iam.PolicyStatement({ actions: ['bedrock:InvokeModel'], resources: novaArns }));
    worker.addToRolePolicy(new iam.PolicyStatement({ actions: ['bedrock:ApplyGuardrail'], resources: [guardrail.attrGuardrailArn] }));
    worker.addToRolePolicy(new iam.PolicyStatement({ actions: ['geo:BatchEvaluateGeofences'], resources: [geofences.attrArn] }));
    worker.addToRolePolicy(new iam.PolicyStatement({
      // These APIs do not support resource-level permissions.
      actions: ['comprehend:DetectDominantLanguage', 'translate:TranslateText', 'rekognition:DetectLabels',
        'rekognition:DetectModerationLabels', 'polly:SynthesizeSpeech', 'geo-places:ReverseGeocode'],
      resources: ['*'],
    }));
    // Concurrency budgets per lane: life-threat reports get the larger share (REL10-BP03 bulkheads).
    worker.addEventSource(new SqsEventSource(critical.queue, { batchSize: 10, maxBatchingWindow: cdk.Duration.seconds(1), maxConcurrency: 4, reportBatchItemFailures: true }));
    worker.addEventSource(new SqsEventSource(standard.queue, { batchSize: 10, maxBatchingWindow: cdk.Duration.seconds(2), maxConcurrency: 2, reportBatchItemFailures: true }));

    const retriage = fn('Retriage', {
      handler: 'retriage.handler', memorySize: 256, timeout: cdk.Duration.seconds(60),
      environment: { CRITICAL_QUEUE_URL: critical.queue.queueUrl, STANDARD_QUEUE_URL: standard.queue.queueUrl },
    });
    reports.grantReadData(retriage);
    critical.queue.grantSendMessages(retriage);
    standard.queue.grantSendMessages(retriage);
    const schedulerRole = new iam.Role(this, 'RetriageSchedulerRole', { assumedBy: new iam.ServicePrincipal('scheduler.amazonaws.com') });
    retriage.grantInvoke(schedulerRole);
    new scheduler.CfnSchedule(this, 'RetriageSchedule', {
      name: `${prefix}-retriage`,
      description: 'Re-triage PROVISIONAL or stuck reports once the AI tier has capacity again',
      scheduleExpression: 'rate(2 minutes)',
      flexibleTimeWindow: { mode: 'OFF' },
      target: { arn: retriage.functionArn, roleArn: schedulerRole.roleArn, retryPolicy: { maximumRetryAttempts: 2 } },
    });

    const reportsApi = fn('ReportsApi', { handler: 'reports_api.handler' });
    reports.grantReadWriteData(reportsApi);
    media.grantRead(reportsApi);

    const uploads = fn('Uploads', { handler: 'uploads.handler', memorySize: 256 });
    media.grantPut(uploads);

    const sitrep = fn('Sitrep', { handler: 'sitrep.handler' });
    reports.grantReadData(sitrep);
    sitrep.addToRolePolicy(new iam.PolicyStatement({ actions: ['bedrock:InvokeModel'], resources: novaArns }));

    const pushSubscribe = fn('PushSubscribe', {
      handler: 'push_subscribe.handler', memorySize: 256,
      environment: { SUBSCRIPTIONS_TABLE: subscriptions.tableName, TEAM_IDS: teams.map(t => t.id).join(',') },
    });
    subscriptions.grantWriteData(pushSubscribe);

    const notifier = new nodejs.NodejsFunction(this, 'WristNotifier', {
      entry: path.join(ROOT, 'services', 'notifier', 'index.mjs'),
      projectRoot: path.join(ROOT, 'services', 'notifier'),
      depsLockFilePath: path.join(ROOT, 'services', 'notifier', 'package-lock.json'),
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 512,
      timeout: cdk.Duration.seconds(20),
      tracing: lambda.Tracing.ACTIVE,
      logGroup: new logs.LogGroup(this, 'WristNotifierLogs', { retention: logs.RetentionDays.ONE_MONTH, removalPolicy: cdk.RemovalPolicy.DESTROY }),
      bundling: {
        format: nodejs.OutputFormat.ESM, externalModules: ['@aws-sdk/*'], target: 'node22',
        banner: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);",
      },
      environment: {
        REPORTS_TABLE: reports.tableName, SUBSCRIPTIONS_TABLE: subscriptions.tableName,
        VAPID_PUBLIC_KEY: props.vapid.publicKey, VAPID_PRIVATE_KEY: props.vapid.privateKey,
        VAPID_SUBJECT: 'mailto:alerts@firstsignal.invalid', ALERT_PRIORITIES: 'P1,P2',
      },
    });
    reports.grantReadWriteData(notifier);
    subscriptions.grantReadWriteData(notifier);
    const notifierDlq = new sqs.Queue(this, 'NotifierDlq', { retentionPeriod: cdk.Duration.days(14), enforceSSL: true });
    new events.Rule(this, 'GeofenceEnter', {
      eventPattern: { source: ['aws.geo'], detailType: ['Location Geofence Event'], resources: [geofences.attrArn], detail: { EventType: ['ENTER'] } },
      targets: [new targets.LambdaFunction(notifier, { deadLetterQueue: notifierDlq, retryAttempts: 20, maxEventAge: cdk.Duration.hours(2) })],
    });

    // ---------- API ----------
    const apiLogs = new logs.LogGroup(this, 'ApiAccessLogs', { retention: logs.RetentionDays.ONE_MONTH, removalPolicy: cdk.RemovalPolicy.DESTROY });
    const api = new apigw.RestApi(this, 'Api', {
      restApiName: `${prefix}-api`,
      cloudWatchRole: true,
      deployOptions: {
        stageName: 'prod',
        tracingEnabled: true,
        accessLogDestination: new apigw.LogGroupLogDestination(apiLogs),
        accessLogFormat: apigw.AccessLogFormat.jsonWithStandardFields(),
        // REL05-BP02: throttle above disaster demand, far below what would let a flood exhaust the account.
        throttlingRateLimit: 300,
        throttlingBurstLimit: 600,
        methodOptions: { '/reports/POST': { throttlingRateLimit: 500, throttlingBurstLimit: 1000 } },
      },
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
    const corsOut = { 'method.response.header.Access-Control-Allow-Origin': "'*'" };
    const corsDecl = { 'method.response.header.Access-Control-Allow-Origin': true };

    const apiDdbRole = new iam.Role(this, 'ApiToDynamoRole', { assumedBy: new iam.ServicePrincipal('apigateway.amazonaws.com') });
    reports.grant(apiDdbRole, 'dynamodb:PutItem', 'dynamodb:GetItem');

    const reportModel = api.addModel('CitizenReport', {
      contentType: 'application/json',
      modelName: 'CitizenReport',
      schema: {
        schema: apigw.JsonSchemaVersion.DRAFT4,
        type: apigw.JsonSchemaType.OBJECT,
        required: ['location', 'clientReportId'],
        properties: {
          text: { type: apigw.JsonSchemaType.STRING, maxLength: 2000 },
          clientTranscript: { type: apigw.JsonSchemaType.STRING, maxLength: 2000 },
          location: {
            type: apigw.JsonSchemaType.OBJECT, required: ['lat', 'lon'],
            properties: {
              lat: { type: apigw.JsonSchemaType.NUMBER, minimum: -90, maximum: 90 },
              lon: { type: apigw.JsonSchemaType.NUMBER, minimum: -180, maximum: 180 },
            },
          },
          lifeThreat: { type: apigw.JsonSchemaType.BOOLEAN },
          wantsAudio: { type: apigw.JsonSchemaType.BOOLEAN },
          peopleCount: { type: [apigw.JsonSchemaType.INTEGER, apigw.JsonSchemaType.NULL], minimum: 0, maximum: 500 },
          photoKey: { type: [apigw.JsonSchemaType.STRING, apigw.JsonSchemaType.NULL], pattern: '^(uploads|scenario)/[A-Za-z0-9/_.-]{1,200}$' },
          audioKey: { type: [apigw.JsonSchemaType.STRING, apigw.JsonSchemaType.NULL], pattern: '^uploads/[A-Za-z0-9/_.-]{1,200}$' },
          clientReportId: { type: apigw.JsonSchemaType.STRING, pattern: '^[A-Za-z0-9-]{8,80}$' },
          contact: { type: [apigw.JsonSchemaType.STRING, apigw.JsonSchemaType.NULL], maxLength: 80 },
          source: { type: apigw.JsonSchemaType.STRING, maxLength: 20 },
          runId: { type: [apigw.JsonSchemaType.STRING, apigw.JsonSchemaType.NULL], maxLength: 60 },
          scenarioId: { type: [apigw.JsonSchemaType.STRING, apigw.JsonSchemaType.NULL], maxLength: 60 },
        },
      },
    });
    const bodyValidator = api.addRequestValidator('BodyValidator', { requestValidatorName: 'citizen-report-body', validateRequestBody: true });

    const reportsRes = api.root.addResource('reports');
    // Storage-first accept path: API Gateway -> DynamoDB PutItem (no Lambda, nothing to throttle at 10 concurrency).
    reportsRes.addMethod('POST', new apigw.AwsIntegration({
      service: 'dynamodb', action: 'PutItem',
      options: {
        credentialsRole: apiDdbRole,
        passthroughBehavior: apigw.PassthroughBehavior.NEVER,
        requestTemplates: { 'application/json': vtl('put-report.vm', reports.tableName) },
        integrationResponses: [
          { statusCode: '202', responseTemplates: { 'application/json': vtl('put-report-response.vm', reports.tableName) }, responseParameters: corsOut },
          { statusCode: '503', selectionPattern: '5\\d{2}', responseTemplates: { 'application/json': '{"message": "Busy, please retry", "requestId": "$context.requestId"}' }, responseParameters: corsOut },
        ],
      },
    }), {
      requestValidator: bodyValidator,
      requestModels: { 'application/json': reportModel },
      methodResponses: ['202', '400', '503'].map(statusCode => ({ statusCode, responseParameters: corsDecl })),
    });
    reportsRes.addMethod('GET', new apigw.LambdaIntegration(reportsApi), authed);
    const one = reportsRes.addResource('{id}');
    one.addMethod('GET', new apigw.LambdaIntegration(reportsApi), authed);
    one.addMethod('PATCH', new apigw.LambdaIntegration(reportsApi), authed);
    // Citizen status by unguessable id: API Gateway -> DynamoDB GetItem (no Lambda).
    one.addResource('status').addMethod('GET', new apigw.AwsIntegration({
      service: 'dynamodb', action: 'GetItem',
      options: {
        credentialsRole: apiDdbRole,
        passthroughBehavior: apigw.PassthroughBehavior.NEVER,
        requestTemplates: { 'application/json': vtl('get-status.vm', reports.tableName) },
        integrationResponses: [
          { statusCode: '200', responseTemplates: { 'application/json': vtl('get-status-response.vm', reports.tableName) }, responseParameters: corsOut },
          { statusCode: '503', selectionPattern: '5\\d{2}', responseTemplates: { 'application/json': '{"message": "Busy, please retry"}' }, responseParameters: corsOut },
        ],
      },
    }), {
      requestParameters: { 'method.request.path.id': true },
      methodResponses: ['200', '404', '503'].map(statusCode => ({ statusCode, responseParameters: corsDecl })),
    });
    api.root.addResource('uploads').addMethod('POST', new apigw.LambdaIntegration(uploads));
    api.root.addResource('sitrep').addMethod('POST', new apigw.LambdaIntegration(sitrep), authed);
    api.root.addResource('push').addResource('subscribe').addMethod('POST', new apigw.LambdaIntegration(pushSubscribe), authed);

    // ---------- Web (CloudFront + S3) ----------
    const site = new s3.Bucket(this, 'Site', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL, enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY, autoDeleteObjects: true,
    });
    const distribution = new cloudfront.Distribution(this, 'Web', {
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(site),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        responseHeadersPolicy: cloudfront.ResponseHeadersPolicy.SECURITY_HEADERS,
      },
      additionalBehaviors: {
        // Spoken replies (generic safety guidance, no personal data) served by unguessable path.
        'replies/*': {
          origin: origins.S3BucketOrigin.withOriginAccessControl(media),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          responseHeadersPolicy: cloudfront.ResponseHeadersPolicy.SECURITY_HEADERS,
        },
      },
      defaultRootObject: 'index.html',
      errorResponses: [403, 404].map(code => ({ httpStatus: code, responseHttpStatus: 200, responsePagePath: '/index.html' })),
    });
    const webDist = path.join(ROOT, 'web', 'dist');
    // Optional one-click demo responder for judges (git-ignored; the account is created out of band and
    // can be disabled after judging). Its password is public by design: it ships in config.json.
    const demoFile = path.join(ROOT, 'infra', '.demo-login.local');
    const demo = fs.existsSync(demoFile) ? JSON.parse(fs.readFileSync(demoFile, 'utf8')) as { email: string; password: string } : undefined;
    if (fs.existsSync(webDist)) {
      new s3deploy.BucketDeployment(this, 'DeployWeb', {
        destinationBucket: site,
        distribution,
        sources: [
          s3deploy.Source.asset(webDist),
          s3deploy.Source.jsonData('config.json', {
            stage: props.stage, intakeMode: 'async', apiUrl: api.url, region: this.region,
            userPoolId: userPool.userPoolId, userPoolClientId: userPoolClient.userPoolClientId,
            mapKey: mapKeyValue.getResponseField('Key'), vapidPublicKey: props.vapid.publicKey, teams,
            ...(demo ? { demo } : {}),
          }),
        ],
        memoryLimit: 512,
      });
    }

    // ---------- Detection: alarms -> ops topic, dashboard (OPS06-BP01, REL06-BP03) ----------
    const minute = cdk.Duration.minutes(1);
    const alarm = (id: string, metric: cw.IMetric, threshold: number, description: string, periods = 1) => {
      const a = new cw.Alarm(this, id, {
        alarmName: `${prefix}-${id}`, alarmDescription: description, metric, threshold, evaluationPeriods: periods,
        comparisonOperator: cw.ComparisonOperator.GREATER_THAN_THRESHOLD, treatMissingData: cw.TreatMissingData.NOT_BREACHING,
      });
      a.addAlarmAction(new cwActions.SnsAction(opsTopic));
      a.addOkAction(new cwActions.SnsAction(opsTopic));
      return a;
    };
    const dlqDepth = new cw.MathExpression({
      expression: 'c + s + p + n', period: minute, label: 'messages in DLQs',
      usingMetrics: {
        c: critical.dlq.metricApproximateNumberOfMessagesVisible({ period: minute }),
        s: standard.dlq.metricApproximateNumberOfMessagesVisible({ period: minute }),
        p: pipeDlq.metricApproximateNumberOfMessagesVisible({ period: minute }),
        n: notifierDlq.metricApproximateNumberOfMessagesVisible({ period: minute }),
      },
    });
    const bedrockThrottles = new cw.Metric({ namespace: 'AWS/Bedrock', metricName: 'InvocationThrottles', statistic: 'Sum', period: minute });
    const criticalAge = critical.queue.metricApproximateAgeOfOldestMessage({ period: minute, statistic: 'Maximum' });
    const standardAge = standard.queue.metricApproximateAgeOfOldestMessage({ period: minute, statistic: 'Maximum' });
    alarm('CriticalLaneWaiting', criticalAge, 120, 'A life-threat report has waited more than 2 minutes for triage');
    alarm('StandardLaneWaiting', standardAge, 900, 'Standard reports have waited more than 15 minutes for triage');
    alarm('ReportsInDLQ', dlqDepth, 0, 'One or more reports failed processing repeatedly and need attention');
    alarm('Intake5xx', api.metricServerError({ period: minute, statistic: 'Sum' }), 5, 'The intake API is returning server errors');
    alarm('WorkerErrors', worker.metricErrors({ period: minute, statistic: 'Sum' }), 0, 'Triage worker invocations are failing');
    alarm('BedrockThrottling', bedrockThrottles, 100, 'Bedrock is throttling heavily: triage is degrading to fallback models');

    const triaged = (engine: string) => new cw.Metric({ namespace: 'FirstSignal', metricName: 'Triaged', dimensionsMap: { Engine: engine }, statistic: 'Sum', period: minute, label: engine });
    new cw.Dashboard(this, 'OpsDashboard', {
      dashboardName: `${prefix}-ops`,
      widgets: [
        [
          new cw.GraphWidget({ title: 'Reports accepted vs API errors', left: [api.metricCount({ period: minute, statistic: 'Sum', label: 'requests' })], right: [api.metricServerError({ period: minute, statistic: 'Sum', label: '5XX' }), api.metricClientError({ period: minute, statistic: 'Sum', label: '4XX' })], width: 8 }),
          new cw.GraphWidget({ title: 'Triage backlog by lane', left: [critical.queue.metricApproximateNumberOfMessagesVisible({ period: minute, label: 'critical waiting' }), standard.queue.metricApproximateNumberOfMessagesVisible({ period: minute, label: 'standard waiting' })], right: [criticalAge, standardAge], width: 8 }),
          new cw.GraphWidget({ title: 'Triaged by engine', left: [triaged('nova-lite'), triaged('nova-micro'), triaged('rules')], width: 8 }),
        ],
        [
          new cw.GraphWidget({ title: 'Bedrock invocations vs throttles', left: [new cw.Metric({ namespace: 'AWS/Bedrock', metricName: 'Invocations', statistic: 'Sum', period: minute }), bedrockThrottles], width: 8 }),
          new cw.GraphWidget({ title: 'Worker concurrency and errors', left: [worker.metric('ConcurrentExecutions', { statistic: 'Maximum', period: minute })], right: [worker.metricErrors({ period: minute }), worker.metricThrottles({ period: minute })], width: 8 }),
          new cw.GraphWidget({ title: 'Time to triage (s, p95) by lane', left: ['critical', 'standard'].map(l => new cw.Metric({ namespace: 'FirstSignal', metricName: 'TimeToTriage', dimensionsMap: { Lane: l }, statistic: 'p95', period: minute, label: l })), width: 8 }),
        ],
        [new cw.AlarmStatusWidget({ title: 'Alarms', alarms: this.node.findAll().filter((c): c is cw.Alarm => c instanceof cw.Alarm), width: 24 })],
      ],
    });

    // ---------- Guardrail demo: `cdk synth -c demoRegression=<kind>` deliberately reintroduces a v1 mistake ----------
    const regression = this.node.tryGetContext('demoRegression');
    if (regression === 'queue-without-dlq') new sqs.Queue(this, 'QuickFixQueue');
    if (regression === 'table-without-pitr') new dynamodb.Table(this, 'QuickFixTable', { partitionKey: { name: 'id', type: dynamodb.AttributeType.STRING } });

    // ---------- Outputs ----------
    new cdk.CfnOutput(this, 'WebUrl', { value: `https://${distribution.distributionDomainName}` });
    new cdk.CfnOutput(this, 'ApiUrl', { value: api.url });
    new cdk.CfnOutput(this, 'ReportsTable', { value: reports.tableName });
    new cdk.CfnOutput(this, 'MediaBucket', { value: media.bucketName });
    new cdk.CfnOutput(this, 'UserPoolId', { value: userPool.userPoolId });
    new cdk.CfnOutput(this, 'UserPoolClientId', { value: userPoolClient.userPoolClientId });
    new cdk.CfnOutput(this, 'GeofenceCollection', { value: geofences.collectionName });
    new cdk.CfnOutput(this, 'WorkerFunction', { value: worker.functionName });
    new cdk.CfnOutput(this, 'CriticalQueueUrl', { value: critical.queue.queueUrl });
    new cdk.CfnOutput(this, 'StandardQueueUrl', { value: standard.queue.queueUrl });
    new cdk.CfnOutput(this, 'OpsTopicArn', { value: opsTopic.topicArn });
    new cdk.CfnOutput(this, 'DashboardName', { value: `${prefix}-ops` });
  }
}
