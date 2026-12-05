import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

export async function currentUser() {
  const session = await getServerSession(authOptions);
  const user = session?.user as { id?: string; name?: string | null; email?: string | null } | undefined;
  if (!user?.id) return null;
  return { id: user.id, name: user.name, email: user.email };
}
