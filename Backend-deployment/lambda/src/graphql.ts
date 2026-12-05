// import type { APIGatewayProxyHandlerV2 } from 'aws-lambda';
// import {
//   buildSchema,
//   getOperationAST,
//   graphql,
//   parse,
//   subscribe,
//   type ExecutionResult,
// } from 'graphql';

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

//   input CreateEmployeeInput {
//     name: String!
//     email: String!
//     department: String!
//   }

//   type Query {
//     hello: String!
//     employees(search: String, limit: Int, offset: Int): [Employee!]!
//     employeeStats: [DepartmentStat!]!
//   }

//   type Mutation {
//     createEmployee(input: CreateEmployeeInput!): Employee!
//   }

//   type Subscription {
//     countdown(from: Int): Int!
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
//   // ---- Queries ----
//   hello: () => 'Hello from Lambda GraphQL test 🚀', // served directly by Lambda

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

//   // ---- Mutations (forwarded to ECS, which owns the database) ----
//   createEmployee: async (args: { input: { name: string; email: string; department: string } }) =>
//     (
//       await forward<{ createEmployee: unknown }>(
//         `mutation($input: CreateEmployeeInput!) {
//            createEmployee(input: $input) { id name email department createdAt }
//          }`,
//         args,
//       )
//     ).createEmployee,

//   // ---- Subscriptions (simple demo, no WebSocket) ----
//   // Must return an async iterable. Each yielded object is one event.
//   countdown: async function* (args: { from?: number }) {
//     for (let i = Math.min(args.from ?? 3, 10); i > 0; i--) {
//       await new Promise((r) => setTimeout(r, 300));
//       yield { countdown: i };
//     }
//   },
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

//   try {
//     const document = parse(payload.query);
//     const op = getOperationAST(document, payload.operationName);

//     // Subscription over plain HTTP: run it to completion and return all events at once.
//     if (op?.operation === 'subscription') {
//       const result = await subscribe({
//         schema,
//         document,
//         rootValue,
//         variableValues: payload.variables,
//         operationName: payload.operationName,
//       });

//       if (!(Symbol.asyncIterator in result)) return json(200, result); // validation error

//       const events: ExecutionResult[] = [];
//       for await (const ev of result) events.push(ev);
//       return json(200, { data: { events: events.map((e) => e.data) } });
//     }

//     // Queries and mutations
//     const result = await graphql({
//       schema,
//       source: payload.query,
//       rootValue,
//       variableValues: payload.variables,
//       operationName: payload.operationName,
//     });
//     return json(200, result);
//   } catch (err) {
//     return json(400, { errors: [{ message: (err as Error).message }] });
//   }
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

// Lambda handles one request at a time per instance, so a module-level id is safe here.
let currentRequestId = 'none';

/** Lambda -> private ECS GraphQL server (internal ALB, reachable only inside the VPC). */
async function forward<T>(label: string, query: string, variables: Record<string, unknown>): Promise<T> {
  const started = Date.now();
  console.log(`[LAMBDA][${currentRequestId}] -> forwarding "${label}" to ECS`);
  const res = await fetch(`${process.env.ECS_GRAPHQL_URL}/graphql`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-request-id': currentRequestId },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    console.error(`[LAMBDA][${currentRequestId}] <- ECS failed HTTP ${res.status}`);
    throw new Error(`ECS responded with HTTP ${res.status}`);
  }
  const json = (await res.json()) as { data?: T; errors?: { message: string }[] };
  if (json.errors?.length) {
    console.error(`[LAMBDA][${currentRequestId}] <- ECS returned error: ${json.errors[0].message}`);
    throw new Error(json.errors[0].message);
  }
  console.log(`[LAMBDA][${currentRequestId}] <- ECS replied OK for "${label}" in ${Date.now() - started}ms`);
  return json.data as T;
}

const rootValue = {
  // ---- Queries ----
  hello: () => {
    console.log(`[LAMBDA][${currentRequestId}] hello answered by Lambda itself (no ECS, no RDS)`);
    return 'Hello from Lambda GraphQL test 🚀';
  },

  employees: async (args: { search?: string; limit?: number; offset?: number }) =>
    (
      await forward<{ employees: unknown[] }>(
        'employees',
        `query($search: String, $limit: Int, $offset: Int) {
           employees(search: $search, limit: $limit, offset: $offset) { id name email department createdAt }
         }`,
        args,
      )
    ).employees,

  employeeStats: async () =>
    (
      await forward<{ employeeStats: unknown[] }>(
        'employeeStats',
        'query { employeeStats { department count } }',
        {},
      )
    ).employeeStats,

  // ---- Mutations (forwarded to ECS, which owns the database) ----
  createEmployee: async (args: { input: { name: string; email: string; department: string } }) =>
    (
      await forward<{ createEmployee: unknown }>(
        'createEmployee',
        `mutation($input: CreateEmployeeInput!) {
           createEmployee(input: $input) { id name email department createdAt }
         }`,
        args,
      )
    ).createEmployee,

  // ---- Subscriptions (simple demo, no WebSocket) ----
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

export const handler: APIGatewayProxyHandlerV2 = async (event, context) => {
  currentRequestId = context.awsRequestId;
  const started = Date.now();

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
    console.log(`[LAMBDA][${currentRequestId}] request received: ${op?.operation ?? 'unknown'}`);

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
    console.log(`[LAMBDA][${currentRequestId}] request finished in ${Date.now() - started}ms`);
    return json(200, result);
  } catch (err) {
    console.error(`[LAMBDA][${currentRequestId}] error: ${(err as Error).message}`);
    return json(400, { errors: [{ message: (err as Error).message }] });
  }
};