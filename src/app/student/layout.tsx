import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

export default async function StudentLayout({ children }: LayoutProps<"/student">) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect("/");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile) {
    redirect("/?error=profile");
  }

  if (profile.role === "teacher" || profile.role === "admin") {
    redirect("/teacher");
  }

  return children;
}
