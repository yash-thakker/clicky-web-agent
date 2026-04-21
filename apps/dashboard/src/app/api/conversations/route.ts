export async function GET() {
  // TODO: Return paginated conversations for current project

  return new Response(JSON.stringify({ conversations: [] }), {
    headers: { "Content-Type": "application/json" },
  });
}
