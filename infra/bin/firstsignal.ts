#!/usr/bin/env node
import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import { FirstSignalStack } from '../lib/firstsignal-stack';

const app = new cdk.App();
const stage: string = app.node.tryGetContext('stage') ?? 'before';
const alertEmail: string | undefined = app.node.tryGetContext('alertEmail');

// VAPID keys for Web Push live in an untracked local file (see scripts/README in the repo root).
const vapidFile = path.join(__dirname, '..', '.vapid.json');
const vapid = fs.existsSync(vapidFile)
  ? JSON.parse(fs.readFileSync(vapidFile, 'utf8'))
  : { publicKey: 'UNSET', privateKey: 'UNSET' };

const stageName = stage.charAt(0).toUpperCase() + stage.slice(1);
const stack = new FirstSignalStack(app, `FirstSignal-${stageName}`, {
  stage,
  alertEmail,
  vapid,
  // Pinned: CDK refuses to deploy with credentials for any other account.
  env: { account: '889081505556', region: 'us-east-1' },
  description: `FirstSignal (${stage}) - AI-triaged disaster distress reporting`,
});
cdk.Tags.of(stack).add('project', 'firstsignal');
cdk.Tags.of(stack).add('stage', stage);
