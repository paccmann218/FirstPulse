import { Annotations, IAspect, Stack } from 'aws-cdk-lib';
import { IConstruct } from 'constructs';
import * as apigw from 'aws-cdk-lib/aws-apigateway';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as lambda from 'aws-cdk-lib/aws-lambda';

/**
 * Architecture guardrails that lock in the fixes from the Well-Architected review (review/01-before).
 * They run at `cdk synth`. A violation is an error and fails the synth, so the v1 failure modes cannot quietly return.
 *
 *  FS-01  REL01-BP03 / REL04-BP02  Citizen intake (POST /reports) must be storage-first: no Lambda proxy in the accept path.
 *  FS-02  REL05-BP01 / OPS06-BP01  Every SQS work queue must have a dead-letter queue.
 *  FS-03  REL09-BP01              Every DynamoDB table must have point-in-time recovery.
 *  FS-04  OPS01-BP01 / REL06-BP01  Every application Lambda must have active tracing and a log group with retention.
 */
export class FirstSignalGuardrails implements IAspect {
  constructor(private readonly mode: 'error' | 'warn' = 'error') {}

  private flag(node: IConstruct, rule: string, msg: string) {
    const text = `[${rule}] ${msg}`;
    if (this.mode === 'error') Annotations.of(node).addError(text);
    else Annotations.of(node).addWarningV2(rule, text);
  }

  visit(node: IConstruct): void {
    // FS-01: storage-first intake
    if (node instanceof apigw.Method && node.resource.path === '/reports' && node.httpMethod === 'POST') {
      const cfn = node.node.defaultChild as apigw.CfnMethod;
      const integration = Stack.of(node).resolve(cfn.integration) as { type?: string } | undefined;
      if (!integration || integration.type === 'AWS_PROXY') {
        this.flag(node, 'FS-01', 'POST /reports must persist the report directly (API Gateway service integration), not call a Lambda that does AI work before storing it. See REL01-BP03.');
      }
    }
    // FS-02: work queues need a DLQ
    if (node instanceof sqs.CfnQueue) {
      const id = node.node.path.toLowerCase();
      const isDlq = id.includes('dlq') || id.includes('deadletter');
      const redrive = Stack.of(node).resolve(node.redrivePolicy);
      if (!isDlq && !redrive) {
        this.flag(node, 'FS-02', `Queue ${node.node.path} has no dead-letter queue: failed reports would be retried forever or silently dropped.`);
      }
    }
    // FS-03: PITR on every table
    if (node instanceof dynamodb.CfnTable) {
      const pitr = Stack.of(node).resolve(node.pointInTimeRecoverySpecification) as { pointInTimeRecoveryEnabled?: boolean } | undefined;
      if (!pitr?.pointInTimeRecoveryEnabled) {
        this.flag(node, 'FS-03', `Table ${node.node.path} must enable point-in-time recovery (life-safety records).`);
      }
    }
    // FS-04: observability on application Lambdas (CDK-internal custom-resource handlers excluded)
    if (node instanceof lambda.Function && !node.node.path.includes('Custom') && !node.node.path.includes('AWS679f53fac')) {
      const cfn = node.node.defaultChild as lambda.CfnFunction;
      const tracing = Stack.of(node).resolve(cfn.tracingConfig) as { mode?: string } | undefined;
      const logging = Stack.of(node).resolve(cfn.loggingConfig) as { logGroup?: unknown } | undefined;
      if (tracing?.mode !== 'Active') this.flag(node, 'FS-04', `Function ${node.node.path} must enable active X-Ray tracing.`);
      if (!logging?.logGroup) this.flag(node, 'FS-04', `Function ${node.node.path} must use an explicit log group with retention.`);
    }
  }
}
