import { requireSupabase } from "./supabase";
import type {
  Budget,
  Category,
  Household,
  HouseholdInvite,
  HouseholdMember,
  InviteRole,
  Transaction,
  TransactionType,
} from "./types";

export async function listHouseholds(): Promise<Household[]> {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("households")
    .select("id, name, created_by, created_at")
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as Household[];
}

export async function createHousehold(name: string): Promise<Household> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc("create_household", { household_name: name });
  if (error) throw error;
  return data as Household;
}

export async function listCategories(householdId: string): Promise<Category[]> {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("categories")
    .select("id, household_id, name, type, color, created_at")
    .or(`household_id.eq.${householdId},household_id.is.null`)
    .order("name", { ascending: true });
  if (error) throw error;
  return (data ?? []) as Category[];
}

export async function listTransactions(householdId: string): Promise<Transaction[]> {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("transactions")
    .select("id, household_id, user_id, type, amount, category_id, occurred_on, note, created_at, category:categories(id, household_id, name, type, color, created_at)")
    .eq("household_id", householdId)
    .order("occurred_on", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((row) => {
    const category = Array.isArray(row.category) ? row.category[0] ?? null : row.category;
    return {
      ...row,
      category: category as Category | null,
    } as Transaction;
  });
}

export async function addTransaction(input: {
  householdId: string;
  userId: string;
  type: TransactionType;
  amount: number;
  categoryId: string | null;
  occurredOn: string;
  note: string | null;
}): Promise<Transaction> {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("transactions")
    .insert({
      household_id: input.householdId,
      user_id: input.userId,
      type: input.type,
      amount: input.amount,
      category_id: input.categoryId,
      occurred_on: input.occurredOn,
      note: input.note,
    })
    .select("id, household_id, user_id, type, amount, category_id, occurred_on, note, created_at")
    .single();
  if (error) throw error;
  return data as Transaction;
}

export async function deleteTransaction(id: string): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase.from("transactions").delete().eq("id", id);
  if (error) throw error;
}

export async function listHouseholdMembers(householdId: string): Promise<HouseholdMember[]> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc("list_household_members", {
    target_household_id: householdId,
  });
  if (error) throw error;
  return (data ?? []) as HouseholdMember[];
}

export async function listHouseholdInvites(householdId: string): Promise<HouseholdInvite[]> {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("household_invites")
    .select("id, household_id, email, role, status, invited_by, created_at, accepted_at")
    .eq("household_id", householdId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as HouseholdInvite[];
}

export async function listPendingInvites(email?: string): Promise<HouseholdInvite[]> {
  const supabase = requireSupabase();
  let query = supabase
    .from("household_invites")
    .select("id, household_id, email, role, status, invited_by, created_at, accepted_at, household:households(name)")
    .eq("status", "pending")
    .order("created_at", { ascending: false });

  if (email) {
    query = query.ilike("email", email);
  }

  const { data, error } = await query;
  if (error) throw error;

  return (data ?? []).map((row) => {
    const household = Array.isArray(row.household) ? row.household[0] ?? null : row.household;
    return {
      ...row,
      household: household as { name: string } | null,
    } as HouseholdInvite;
  });
}

export async function createHouseholdInvite(
  householdId: string,
  email: string,
  role: InviteRole,
): Promise<HouseholdInvite> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc("create_household_invite", {
    target_household_id: householdId,
    invite_email: email,
    invite_role: role,
  });
  if (error) throw error;
  return data as HouseholdInvite;
}

export async function acceptHouseholdInvite(inviteId: string): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase.rpc("accept_household_invite", {
    invite_id: inviteId,
  });
  if (error) throw error;
}

export async function declineHouseholdInvite(inviteId: string): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase.rpc("decline_household_invite", {
    invite_id: inviteId,
  });
  if (error) throw error;
}

export async function cancelHouseholdInvite(inviteId: string): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase.rpc("cancel_household_invite", {
    invite_id: inviteId,
  });
  if (error) throw error;
}

export async function updateMemberRole(
  householdId: string,
  userId: string,
  role: InviteRole,
): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase
    .from("household_members")
    .update({ role })
    .eq("household_id", householdId)
    .eq("user_id", userId);
  if (error) throw error;
}

export async function removeHouseholdMember(householdId: string, userId: string): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase
    .from("household_members")
    .delete()
    .eq("household_id", householdId)
    .eq("user_id", userId);
  if (error) throw error;
}

export async function listBudgets(householdId: string, month: string): Promise<Budget[]> {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("budgets")
    .select("id, household_id, category_id, month, amount, created_by, created_at, updated_at")
    .eq("household_id", householdId)
    .eq("month", month);
  if (error) throw error;
  return (data ?? []) as Budget[];
}

export async function upsertBudget(input: {
  householdId: string;
  categoryId: string;
  month: string;
  amount: number;
  userId: string;
}): Promise<Budget> {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("budgets")
    .upsert(
      {
        household_id: input.householdId,
        category_id: input.categoryId,
        month: input.month,
        amount: input.amount,
        created_by: input.userId,
      },
      { onConflict: "household_id,category_id,month" },
    )
    .select("id, household_id, category_id, month, amount, created_by, created_at, updated_at")
    .single();
  if (error) throw error;
  return data as Budget;
}

export async function deleteBudget(id: string): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase.from("budgets").delete().eq("id", id);
  if (error) throw error;
}
