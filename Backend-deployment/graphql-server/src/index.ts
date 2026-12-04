import { ApolloServer } from '@apollo/server';
import { expressMiddleware } from '@apollo/server/express4';
import express from 'express';
import { closePool, getPool } from './db';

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

  type Query {
    employees(search: String, limit: Int, offset: Int): [Employee!]!
    employeeStats: [DepartmentStat!]!
  }
`;

type Row = { id: number; name: string; email: string; department: string; created_at: Date };

const resolvers = {
  Query: {
    employees: async (_: unknown, args: { search?: string; limit?: number; offset?: number }) => {
      const limit = Math.min(Math.max(args.limit ?? 50, 1), 200);
      const offset = Math.max(args.offset ?? 0, 0);
      const search = args.search ? `%${args.search}%` : null;
      const { rows } = await (await getPool()).query<Row>(
        `SELECT * FROM employees
          WHERE $1::text IS NULL OR name ILIKE $1 OR department ILIKE $1 OR email ILIKE $1
          ORDER BY id LIMIT $2 OFFSET $3`,
        [search, limit, offset],
      );
      return rows.map((r) => ({
        id: String(r.id),
        name: r.name,
        email: r.email,
        department: r.department,
        createdAt: r.created_at.toISOString(),
      }));
    },

    employeeStats: async () => {
      const { rows } = await (await getPool()).query<{ department: string; count: string }>(
        'SELECT department, COUNT(*) AS count FROM employees GROUP BY department ORDER BY department',
      );
      return rows.map((r) => ({ department: r.department, count: Number(r.count) }));
    },
  },
};

async function main() {
  await getPool(); // fail fast if DB is unreachable / secret is wrong

  const server = new ApolloServer({ typeDefs, resolvers });
  await server.start();

  const app = express();
  app.get('/health', (_req, res) => {
    res.status(200).send('ok'); // used by ALB target group + container health check
  });
  app.use('/graphql', express.json(), expressMiddleware(server));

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
