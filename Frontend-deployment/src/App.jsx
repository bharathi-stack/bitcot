// import { useState } from "react";

// const API_URL = window.APP_CONFIG && window.APP_CONFIG.API_URL;

// async function graphql(query, variables = {}) {
//   if (!API_URL) throw new Error("API_URL missing - config.js was not loaded");
//   const res = await fetch(API_URL, {
//     method: "POST",
//     headers: { "Content-Type": "application/json" },
//     body: JSON.stringify({ query, variables }),
//   });
//   const json = await res.json();
//   if (json.errors) throw new Error(json.errors[0].message);
//   return json.data;
// }

// export default function App() {
//   const [output, setOutput] = useState("Click the button to call the APIs...");
//   const [loading, setLoading] = useState(false);

//   const callApi = async () => {
//     setLoading(true);
//     setOutput("Loading...");
//     try {
//       const data = await graphql("{ __typename }");
//       setOutput(JSON.stringify(data, null, 2));
//     } catch (err) {
//       setOutput("Error: " + err.message);
//     } finally {
//       setLoading(false);
//     }
//   };

//   return (
//     <div style={{ fontFamily: "sans-serif", padding: 24 }}>
//       <h1>Welcome to My Application!</h1>
//       <h2>Hosted on AWS S3 + CloudFront</h2>
//       <button onClick={callApi} disabled={loading}>
//         {loading ? "Calling..." : "Call API"}
//       </button>
//       <pre>{output}</pre>
//     </div>
//   );
// }

import { useEffect, useState } from "react";

const API_URL = window.APP_CONFIG && window.APP_CONFIG.API_URL;

async function graphql(query, variables = {}) {
  if (!API_URL) throw new Error("API_URL missing - config.js was not loaded");
  const res = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (json.errors) throw new Error(json.errors[0].message);
  return json.data;
}

const LIST_QUERY = `
  query {
    hello
    employees(limit: 50) { id name email department }
    employeeStats { department count }
  }`;

const CREATE_MUTATION = `
  mutation($input: CreateEmployeeInput!) {
    createEmployee(input: $input) { id name email department }
  }`;

export default function App() {
  const [hello, setHello] = useState("");
  const [employees, setEmployees] = useState([]);
  const [stats, setStats] = useState([]);
  const [form, setForm] = useState({ name: "", email: "", department: "" });
  const [status, setStatus] = useState("Click \"Load data\" to call the API.");
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    setStatus("Loading...");
    try {
      const data = await graphql(LIST_QUERY);
      setHello(data.hello);
      setEmployees(data.employees);
      setStats(data.employeeStats);
      setStatus("Loaded from API (Lambda -> ECS -> RDS)");
    } catch (err) {
      setStatus("Error: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  const add = async (e) => {
    e.preventDefault();
    setLoading(true);
    setStatus("Saving...");
    try {
      await graphql(CREATE_MUTATION, { input: form });
      setForm({ name: "", email: "", department: "" });
      await load();
      setStatus("Employee saved to RDS");
    } catch (err) {
      setStatus("Error: " + err.message);
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const cell = { border: "1px solid #ccc", padding: "6px 10px", textAlign: "left" };

  return (
    <div style={{ fontFamily: "sans-serif", padding: 24, maxWidth: 800 }}>
      <h1>Welcome to AWS CFT templete!</h1>
      <h2>Hosted on AWS S3 + CloudFront</h2>
      {hello && <p><b>Lambda says:</b> {hello}</p>}

      <button onClick={load} disabled={loading}>
        {loading ? "Working..." : "Call API"}
      </button>
      <p>{status}</p>

      <h3>Add employee</h3>
      <form onSubmit={add} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input required placeholder="Name" value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input required type="email" placeholder="Email" value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <input required placeholder="Department" value={form.department}
          onChange={(e) => setForm({ ...form, department: e.target.value })} />
        <button type="submit" disabled={loading}>Add</button>
      </form>

      <h3>Employees</h3>
      <table style={{ borderCollapse: "collapse", width: "100%" }}>
        <thead>
          <tr>
            <th style={cell}>ID</th><th style={cell}>Name</th>
            <th style={cell}>Email</th><th style={cell}>Department</th>
          </tr>
        </thead>
        <tbody>
          {employees.map((emp) => (
            <tr key={emp.id}>
              <td style={cell}>{emp.id}</td><td style={cell}>{emp.name}</td>
              <td style={cell}>{emp.email}</td><td style={cell}>{emp.department}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>Department stats</h3>
      <ul>
        {stats.map((s) => (
          <li key={s.department}>{s.department}: {s.count}</li>
        ))}
      </ul>
    </div>
  );
}