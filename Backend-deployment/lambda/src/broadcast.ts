import { ApiGatewayManagementApiClient, PostToConnectionCommand } from '@aws-sdk/client-apigatewaymanagementapi';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DeleteCommand, DynamoDBDocumentClient, ScanCommand } from '@aws-sdk/lib-dynamodb';

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const table = () => process.env.CONNECTIONS_TABLE as string;

/** Push a message to every connected WebSocket client (the "subscription"). */
export async function broadcast(payload: unknown): Promise<void> {
  const endpoint = process.env.WS_ENDPOINT;
  if (!endpoint) return;

  const api = new ApiGatewayManagementApiClient({ endpoint });
  const { Items = [] } = await ddb.send(
    new ScanCommand({ TableName: table(), ProjectionExpression: 'connectionId' }),
  );
  const data = Buffer.from(JSON.stringify(payload));

  await Promise.all(
    Items.map(async ({ connectionId }) => {
      try {
        await api.send(new PostToConnectionCommand({ ConnectionId: connectionId, Data: data }));
      } catch (err) {
        const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
        if (e.name === 'GoneException' || e.$metadata?.httpStatusCode === 410) {
          await ddb.send(new DeleteCommand({ TableName: table(), Key: { connectionId } }));
        } else {
          console.error('broadcast failed for', connectionId, err);
        }
      }
    }),
  );
}
