// // 


// import { ApolloServer } from '@apollo/server';
// import { expressMiddleware } from '@apollo/server/express4';
// import express from 'express';
// import { closePool, getPool } from './db';

// const typeDefs = `#graphql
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
//     employees(search: String, limit: Int, offset: Int): [Employee!]!
//     employeeStats: [DepartmentStat!]!
//   }

//   type Mutation {
//     createEmployee(input: CreateEmployeeInput!): Employee!
//   }
// `;

// type Row = { id: number; name: string; email: string; department: string; created_at: Date };

// const toEmployee = (r: Row) => ({
//   id: String(r.id),
//   name: r.name,
//   email: r.email,
//   department: r.department,
//   createdAt: r.created_at.toISOString(),
// });

// const resolvers = {
//   Query: {
//     employees: async (_: unknown, args: { search?: string; limit?: number; offset?: number }) => {
//       const limit = Math.min(Math.max(args.limit ?? 50, 1), 200);
//       const offset = Math.max(args.offset ?? 0, 0);
//       const search = args.search ? `%${args.search}%` : null;
//       const { rows } = await (await getPool()).query<Row>(
//         `SELECT * FROM employees
//           WHERE $1::text IS NULL OR name ILIKE $1 OR department ILIKE $1 OR email ILIKE $1
//           ORDER BY id LIMIT $2 OFFSET $3`,
//         [search, limit, offset],
//       );
//       return rows.map(toEmployee);
//     },

//     employeeStats: async () => {
//       const { rows } = await (await getPool()).query<{ department: string; count: string }>(
//         'SELECT department, COUNT(*) AS count FROM employees GROUP BY department ORDER BY department',
//       );
//       return rows.map((r) => ({ department: r.department, count: Number(r.count) }));
//     },
//   },

//   Mutation: {
//     createEmployee: async (
//       _: unknown,
//       args: { input: { name: string; email: string; department: string } },
//     ) => {
//       const { name, email, department } = args.input;
//       try {
//         const { rows } = await (await getPool()).query<Row>(
//           `INSERT INTO employees (name, email, department)
//            VALUES ($1, $2, $3) RETURNING *`,
//           [name, email, department],
//         );
//         return toEmployee(rows[0]);
//       } catch (err: any) {
//         if (err.code === '23505') throw new Error('Email already exists'); // UNIQUE violation
//         throw err;
//       }
//     },
//   },
// };

// async function main() {
//   await getPool(); // fail fast if DB is unreachable / secret is wrong

//   const server = new ApolloServer({ typeDefs, resolvers });
//   await server.start();

//   const app = express();
//   app.get('/health', (_req, res) => {
//     res.status(200).send('ok'); // used by ALB target group + container health check
//   });
//   app.use('/graphql', express.json(), expressMiddleware(server));

//   const port = Number(process.env.PORT ?? 4000);
//   const http = app.listen(port, () => console.log(`GraphQL server listening on :${port}`));

//   // Graceful shutdown so ECS rolling deployments do not drop requests
//   const shutdown = () => {
//     http.close(async () => {
//       await server.stop();
//       await closePool();
//       process.exit(0);
//     });
//   };
//   process.on('SIGTERM', shutdown);
//   process.on('SIGINT', shutdown);
// }

// main().catch((err) => {
//   console.error('Fatal startup error', err);
//   process.exit(1);
// });

import { ApolloServer } from '@apollo/server';
import { expressMiddleware } from '@apollo/server/express4';
import express from 'express';
import { closePool, getPool, runQuery } from './db';

const typeDefs = `#graphql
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
    employees(search: String, limit: Int, offset: Int): [Employee!]!
    employeeStats: [DepartmentStat!]!
  }

  type Mutation {
    createEmployee(input: CreateEmployeeInput!): Employee!
  }
`;

type Ctx = { requestId: string };
type Row = { id: number; name: string; email: string; department: string; created_at: Date };

const toEmployee = (r: Row) => ({
  id: String(r.id),
  name: r.name,
  email: r.email,
  department: r.department,
  createdAt: r.created_at.toISOString(),
});

const resolvers = {
  Query: {
    employees: async (
      _: unknown,
      args: { search?: string; limit?: number; offset?: number },
      ctx: Ctx,
    ) => {
      console.log(`[ECS][${ctx.requestId}] resolver employees called`);
      const limit = Math.min(Math.max(args.limit ?? 50, 1), 200);
      const offset = Math.max(args.offset ?? 0, 0);
      const search = args.search ? `%${args.search}%` : null;
      const { rows } = await runQuery<Row>(
        ctx.requestId,
        'SELECT employees',
        `SELECT * FROM employees
          WHERE $1::text IS NULL OR name ILIKE $1 OR department ILIKE $1 OR email ILIKE $1
          ORDER BY id LIMIT $2 OFFSET $3`,
        [search, limit, offset],
      );
      return rows.map(toEmployee);
    },

    employeeStats: async (_: unknown, __: unknown, ctx: Ctx) => {
      console.log(`[ECS][${ctx.requestId}] resolver employeeStats called`);
      const { rows } = await runQuery<{ department: string; count: string }>(
        ctx.requestId,
        'SELECT employeeStats',
        'SELECT department, COUNT(*) AS count FROM employees GROUP BY department ORDER BY department',
      );
      return rows.map((r) => ({ department: r.department, count: Number(r.count) }));
    },
  },

  Mutation: {
    createEmployee: async (
      _: unknown,
      args: { input: { name: string; email: string; department: string } },
      ctx: Ctx,
    ) => {
      console.log(`[ECS][${ctx.requestId}] resolver createEmployee called`);
      const { name, email, department } = args.input;
      try {
        const { rows } = await runQuery<Row>(
          ctx.requestId,
          'INSERT employee',
          `INSERT INTO employees (name, email, department)
           VALUES ($1, $2, $3) RETURNING *`,
          [name, email, department],
        );
        return toEmployee(rows[0]);
      } catch (err: any) {
        if (err.code === '23505') throw new Error('Email already exists'); // UNIQUE violation
        throw err;
      }
    },
  },
};

async function main() {
  await getPool(); // fail fast if DB is unreachable / secret is wrong

  const server = new ApolloServer<Ctx>({ typeDefs, resolvers });
  await server.start();

  const app = express();
  app.get('/health', (_req, res) => {
    res.status(200).send('ok'); // used by ALB target group + container health check (not logged)
  });
  app.use(
    '/graphql',
    express.json(),
    expressMiddleware(server, {
      context: async ({ req }) => {
        const requestId = String(req.headers['x-request-id'] ?? 'direct');
        console.log(`[ECS][${requestId}] request received from Lambda`);
        return { requestId };
      },
    }),
  );

  const port = Number(process.env.PORT ?? 4000);
  const http = app.listen(port, () => console.log(`GraphQL server listening on :${port}`));

  // Graceful shutdown so ECS rolling deployments do not drop requests
  const shutdown = () => {
    http.close(async () => {
      await server.stop();
      await closePool();
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error('Fatal startup error', err);
  process.exit(1);
});