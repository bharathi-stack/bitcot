// // #teating

// import type { APIGatewayProxyHandlerV2 } from 'aws-lambda';
// import { buildSchema, graphql } from 'graphql';

// const schema = buildSchema(`
//   type Employee {
//     id: ID!
//     name: String!
//     email: String!
//     department: String!
//     createdAt: String!
//   }

//   type DepartmentStat {
//     department: String!
//     count: Int!
//   }

//   type Query {
//     hello: String!
//     employees(search: String, limit: Int, offset: Int): [Employee!]!
//     employeeStats: [DepartmentStat!]!
//   }
// `);

// /** Lambda -> private ECS GraphQL server (internal ALB, reachable only inside the VPC). */
// async function forward<T>(query: string, variables: Record<string, unknown>): Promise<T> {
//   const res = await fetch(`${process.env.ECS_GRAPHQL_URL}/graphql`, {
//     method: 'POST',
//     headers: { 'content-type': 'application/json' },
//     body: JSON.stringify({ query, variables }),
//     signal: AbortSignal.timeout(8000),
//   });
//   if (!res.ok) throw new Error(`ECS responded with HTTP ${res.status}`);
//   const json = (await res.json()) as { data?: T; errors?: { message: string }[] };
//   if (json.errors?.length) throw new Error(json.errors[0].message);
//   return json.data as T;
// }

// const rootValue = {
//   // served directly by Lambda
//   hello: () => 'Hello from Lambda GraphQLsssssssssssss 🚀',

//   // forwarded to the private GraphQL server on ECS Fargate
//   employees: async (args: { search?: string; limit?: number; offset?: number }) =>
//     (
//       await forward<{ employees: unknown[] }>(
//         `query($search: String, $limit: Int, $offset: Int) {
//            employees(search: $search, limit: $limit, offset: $offset) { id name email department createdAt }
//          }`,
//         args,
//       )
//     ).employees,

//   employeeStats: async () =>
//     (await forward<{ employeeStats: unknown[] }>('query { employeeStats { department count } }', {}))
//       .employeeStats,
// };

// const json = (statusCode: number, body: unknown) => ({
//   statusCode,
//   headers: { 'content-type': 'application/json' },
//   body: JSON.stringify(body),
// });

// export const handler: APIGatewayProxyHandlerV2 = async (event) => {
//   let payload: { query?: string; variables?: Record<string, unknown>; operationName?: string };
//   try {
//     const raw = event.isBase64Encoded ? Buffer.from(event.body ?? '', 'base64').toString() : event.body;
//     payload = JSON.parse(raw || '{}');
//   } catch {
//     return json(400, { errors: [{ message: 'Body must be valid JSON' }] });
//   }
//   if (!payload.query) return json(400, { errors: [{ message: 'Missing "query"' }] });

//   const result = await graphql({
//     schema,
//     source: payload.query,
//     rootValue,
//     variableValues: payload.variables,
//     operationName: payload.operationName,
//   });
//   return json(200, result);
// };

import type { APIGatewayProxyHandlerV2 } from 'aws-lambda';
import {
  buildSchema,
  getOperationAST,
  graphql,
  parse,
  subscribe,
  type ExecutionResult,
} from 'graphql';

const schema = buildSchema(`
  type Employee {
    id: ID!
    name: String!
    email: String!
    department: String!
    createdAt: String!
  }

  type DepartmentStat {
    department: String!
    count: Int!
  }

  input CreateEmployeeInput {
    name: String!
    email: String!
    department: String!
  }

  type Query {
    hello: String!
    employees(search: String, limit: Int, offset: Int): [Employee!]!
    employeeStats: [DepartmentStat!]!
  }

  type Mutation {
    createEmployee(input: CreateEmployeeInput!): Employee!
  }

  type Subscription {
    countdown(from: Int): Int!
  }
`);

/** Lambda -> private ECS GraphQL server (internal ALB, reachable only inside the VPC). */
async function forward<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${process.env.ECS_GRAPHQL_URL}/graphql`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`ECS responded with HTTP ${res.status}`);
  const json = (await res.json()) as { data?: T; errors?: { message: string }[] };
  if (json.errors?.length) throw new Error(json.errors[0].message);
  return json.data as T;
}

const rootValue = {
  // ---- Queries ----
  hello: () => 'Hello from Lambda GraphQL test 🚀', // served directly by Lambda

  employees: async (args: { search?: string; limit?: number; offset?: number }) =>
    (
      await forward<{ employees: unknown[] }>(
        `query($search: String, $limit: Int, $offset: Int) {
           employees(search: $search, limit: $limit, offset: $offset) { id name email department createdAt }
         }`,
        args,
      )
    ).employees,

  employeeStats: async () =>
    (await forward<{ employeeStats: unknown[] }>('query { employeeStats { department count } }', {}))
      .employeeStats,

  // ---- Mutations (forwarded to ECS, which owns the database) ----
  createEmployee: async (args: { input: { name: string; email: string; department: string } }) =>
    (
      await forward<{ createEmployee: unknown }>(
        `mutation($input: CreateEmployeeInput!) {
           createEmployee(input: $input) { id name email department createdAt }
         }`,
        args,
      )
    ).createEmployee,

  // ---- Subscriptions (simple demo, no WebSocket) ----
  // Must return an async iterable. Each yielded object is one event.
  countdown: async function* (args: { from?: number }) {
    for (let i = Math.min(args.from ?? 3, 10); i > 0; i--) {
      await new Promise((r) => setTimeout(r, 300));
      yield { countdown: i };
    }
  },
};

const json = (statusCode: number, body: unknown) => ({
  statusCode,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  let payload: { query?: string; variables?: Record<string, unknown>; operationName?: string };
  try {
    const raw = event.isBase64Encoded ? Buffer.from(event.body ?? '', 'base64').toString() : event.body;
    payload = JSON.parse(raw || '{}');
  } catch {
    return json(400, { errors: [{ message: 'Body must be valid JSON' }] });
  }
  if (!payload.query) return json(400, { errors: [{ message: 'Missing "query"' }] });

  try {
    const document = parse(payload.query);
    const op = getOperationAST(document, payload.operationName);

    // Subscription over plain HTTP: run it to completion and return all events at once.
    if (op?.operation === 'subscription') {
      const result = await subscribe({
        schema,
        document,
        rootValue,
        variableValues: payload.variables,
        operationName: payload.operationName,
      });

      if (!(Symbol.asyncIterator in result)) return json(200, result); // validation error

      const events: ExecutionResult[] = [];
      for await (const ev of result) events.push(ev);
      return json(200, { data: { events: events.map((e) => e.data) } });
    }

    // Queries and mutations
    const result = await graphql({
      schema,
      source: payload.query,
      rootValue,
      variableValues: payload.variables,
      operationName: payload.operationName,
    });
    return json(200, result);
  } catch (err) {
    return json(400, { errors: [{ message: (err as Error).message }] });
  }
};