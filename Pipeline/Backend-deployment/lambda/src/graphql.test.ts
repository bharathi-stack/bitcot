import { buildSchema } from 'graphql';
import { describe, expect, it } from 'vitest';
import { handler } from './graphql';
import { typeDefs } from './schema';

// These tests need no AWS account or database: they exercise request
// validation and schema handling, which run before any DB call.
type Result = { statusCode: number; body: string };
const call = (body: string): Promise<Result> =>
  Promise.resolve(handler({ body, isBase64Encoded: false } as never, {} as never, () => undefined)) as Promise<Result>;

describe('GraphQL Lambda handler', () => {
  it('rejects a body that is not JSON', async () => {
    const res = await call('not json');
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).errors[0].message).toMatch(/valid JSON/);
  });

  it('rejects a request without a query', async () => {
    const res = await call(JSON.stringify({}));
    expect(res.statusCode).toBe(400);
  });

  it('returns a GraphQL error for an unknown field', async () => {
    const res = await call(JSON.stringify({ query: '{ nope }' }));
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).errors[0].message).toMatch(/Cannot query field/);
  });

  it('validates required mutation arguments', async () => {
    const res = await call(JSON.stringify({ query: 'mutation { addEmployee(name: "x") { id } }' }));
    expect(JSON.parse(res.body).errors).toBeDefined();
  });
});

describe('GraphQL schema', () => {
  const schema = buildSchema(typeDefs);

  it('exposes the expected queries', () => {
    const fields = Object.keys(schema.getQueryType()!.getFields());
    expect(fields).toEqual(expect.arrayContaining(['employee', 'employees', 'employeeStats']));
  });

  it('exposes the expected mutations', () => {
    const fields = Object.keys(schema.getMutationType()!.getFields());
    expect(fields).toEqual(expect.arrayContaining(['addEmployee', 'updateEmployee', 'deleteEmployee']));
  });

  it('declares the employee subscription', () => {
    expect(schema.getSubscriptionType()!.getFields()).toHaveProperty('onEmployeeAdded');
  });
});
