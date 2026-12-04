export const typeDefs = /* GraphQL */ `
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
    # served by Lambda (direct RDS)
    employee(id: ID!): Employee
    # served by the private ECS GraphQL server (Lambda forwards the call)
    employees(search: String, limit: Int, offset: Int): [Employee!]!
    employeeStats: [DepartmentStat!]!
  }

  type Mutation {
    addEmployee(name: String!, email: String!, department: String!): Employee!
    updateEmployee(id: ID!, name: String, email: String, department: String): Employee
    deleteEmployee(id: ID!): Boolean!
  }

  # Delivered over the WebSocket API: every connected client receives
  # { "type": "employeeAdded", "employee": {...} } after addEmployee.
  type Subscription {
    onEmployeeAdded: Employee
  }
`;
