export async function POST(request: Request) {
  // TODO: Implement chat endpoint
  // 1. Validate embed_key
  // 2. Rate limit check
  // 3. Embed transcript via OpenAI
  // 4. pgvector cosine search for top 5 chunks
  // 5. Upload screenshot to Supabase Storage
  // 6. Build Claude prompt with RAG context
  // 7. Stream Anthropic SSE response
  // 8. Store messages in DB

  return new Response(JSON.stringify({ error: "Not implemented" }), {
    status: 501,
    headers: { "Content-Type": "application/json" },
  });
}
