export default function SignupPage() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="w-full max-w-sm space-y-6 p-6">
        <div className="space-y-2 text-center">
          <h1 className="text-2xl font-bold">Create your account</h1>
          <p className="text-muted-foreground text-sm">
            Set up your organization and get your embed code
          </p>
        </div>
        {/* Supabase auth form will go here */}
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          Signup form placeholder — Supabase integration next
        </div>
      </div>
    </div>
  );
}
