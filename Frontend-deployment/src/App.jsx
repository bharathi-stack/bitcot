import { useState } from "react";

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

export default function App() {
  const [output, setOutput] = useState("Click the button to call the APIs...");
  const [loading, setLoading] = useState(false);

  const callApi = async () => {
    setLoading(true);
    setOutput("Loading...");
    try {
      const data = await graphql("{ __typename }");
      setOutput(JSON.stringify(data, null, 2));
    } catch (err) {
      setOutput("Error: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ fontFamily: "sans-serif", padding: 24 }}>
      <h1>Welcome to My Application!</h1>
      <h2>Hosted on AWS S3 + CloudFront</h2>
      <button onClick={callApi} disabled={loading}>
        {loading ? "Calling..." : "Call API"}
      </button>
      <pre>{output}</pre>
    </div>
  );
}