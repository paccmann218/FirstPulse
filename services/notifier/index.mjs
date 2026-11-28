// Wrist alerts: Amazon Location geofence ENTER event -> assign rescue team -> Web Push to that team's devices.
// Android Chrome shows the push as a notification, and Galaxy Wearable mirrors it to the Samsung watch.
import * as webpush from 'web-push';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, QueryCommand, UpdateCommand, DeleteCommand } from '@aws-sdk/lib-dynamodb';

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const { REPORTS_TABLE, SUBSCRIPTIONS_TABLE, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, ALERT_PRIORITIES = 'P1,P2' } = process.env;
webpush.setVapidDetails(VAPID_SUBJECT || 'mailto:alerts@firstsignal.invalid', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

const CATEGORY_LABEL = {
  trapped: 'Trapped', medical: 'Medical', fire: 'Fire', rising_water: 'Rising water', structural_collapse: 'Collapse',
  missing_person: 'Missing person', downed_power_line: 'Downed line', shelter_needed: 'Shelter', supplies_needed: 'Supplies',
  hazard_report: 'Hazard', other: 'Report',
};

export const handler = async (event) => {
  const d = event.detail || {};
  if (d.EventType !== 'ENTER') return { skipped: 'not ENTER' };
  const reportId = d.DeviceId;
  const team = d.GeofenceId;

  const { Item: report } = await ddb.send(new GetCommand({ TableName: REPORTS_TABLE, Key: { reportId } }));
  if (!report) return { skipped: 'report not found' };

  await ddb.send(new UpdateCommand({
    TableName: REPORTS_TABLE, Key: { reportId },
    UpdateExpression: 'SET assignedTeam = :t, assignedAtMs = :now',
    ExpressionAttributeValues: { ':t': team, ':now': Date.now() },
  }));

  if (!ALERT_PRIORITIES.split(',').includes(report.priority)) return { assigned: team, pushed: 0 };

  const subs = [];
  for (const t of [team, 'all']) {
    const r = await ddb.send(new QueryCommand({
      TableName: SUBSCRIPTIONS_TABLE, KeyConditionExpression: 'team = :t', ExpressionAttributeValues: { ':t': t },
    }));
    subs.push(...(r.Items || []));
  }

  const people = Number(report.peopleCount || 0);
  const payload = JSON.stringify({
    title: `${report.priority} · ${CATEGORY_LABEL[report.category] || 'Report'}${people ? ` · ${people} ${people === 1 ? 'person' : 'people'}` : ''}`,
    body: `${(report.address || '').split(',')[0] || 'Unknown location'} — ${report.summary || ''}`.slice(0, 180),
    tag: reportId,
    priority: report.priority,
    team,
    url: `/console?report=${reportId}`,
    createdAtMs: Number(report.createdAtMs),
  });

  let pushed = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, payload, { TTL: 600, urgency: 'high' });
      pushed++;
    } catch (err) {
      if (err.statusCode === 404 || err.statusCode === 410) {
        await ddb.send(new DeleteCommand({ TableName: SUBSCRIPTIONS_TABLE, Key: { team: s.team, endpoint: s.endpoint } }));
      } else {
        console.error('push failed', s.endpoint.slice(0, 60), err.statusCode, err.body);
      }
    }
  }));

  await ddb.send(new UpdateCommand({
    TableName: REPORTS_TABLE, Key: { reportId },
    UpdateExpression: 'SET alertedAtMs = :now, alertedDevices = :n',
    ExpressionAttributeValues: { ':now': Date.now(), ':n': pushed },
  }));
  return { assigned: team, pushed };
};
