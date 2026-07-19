import { redirect } from "next/navigation";

// /w/<name> → the Overview tab (tabs are their own routes for deep-linking).
export default async function WorkspaceIndex({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/w/${id}/overview`);
}
