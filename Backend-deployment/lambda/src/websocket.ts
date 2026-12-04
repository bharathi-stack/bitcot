import type { APIGatewayProxyWebsocketHandlerV2 } from 'aws-lambda';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DeleteCommand, DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const TableName = process.env.CONNECTIONS_TABLE as string;

export const connect: APIGatewayProxyWebsocketHandlerV2 = async (event) => {
  await ddb.send(
    new PutCommand({
      TableName,
      Item: {
        connectionId: event.requestContext.connectionId,
        ttl: Math.floor(Date.now() / 1000) + 2 * 60 * 60, // auto-clean after 2h
      },
    }),
  );
  return { statusCode: 200 };
};

export const disconnect: APIGatewayProxyWebsocketHandlerV2 = async (event) => {
  await ddb.send(new DeleteCommand({ TableName, Key: { connectionId: event.requestContext.connectionId } }));
  return { statusCode: 200 };
};
