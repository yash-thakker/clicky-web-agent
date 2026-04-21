export async function POST(request: Request) {
  // TODO: Upload PDF to Supabase Storage, trigger processing

  return new Response(JSON.stringify({ error: "Not implemented" }), {
    status: 501,
    headers: { "Content-Type": "application/json" },
  });
}
