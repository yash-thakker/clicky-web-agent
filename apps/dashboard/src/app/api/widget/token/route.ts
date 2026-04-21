export async function POST() {
  // TODO: Generate short-lived AssemblyAI WebSocket token
  // Return { token: string }

  return new Response(JSON.stringify({ error: "Not implemented" }), {
    status: 501,
    headers: { "Content-Type": "application/json" },
  });
}
