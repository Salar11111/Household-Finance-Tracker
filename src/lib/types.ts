export type TransactionType = "income" | "expense";

export interface Household {
  id: string;
  name: string;
  created_by: string;
  created_at: string;
}

export interface Category {
  id: string;
  household_id: string | null;
  name: string;
  type: TransactionType;
  color: string;
  created_at: string;
}

export interface Transaction {
  id: string;
  household_id: string;
  user_id: string;
  type: TransactionType;
  amount: number;
  category_id: string | null;
  occurred_on: string;
  note: string | null;
  created_at: string;
  category?: Category | null;
}

export type InviteRole = "owner" | "member";
export type InviteStatus = "pending" | "accepted" | "declined" | "cancelled";

export interface HouseholdMember {
  user_id: string;
  email: string;
  role: InviteRole;
  created_at: string;
}

export interface HouseholdInvite {
  id: string;
  household_id: string;
  email: string;
  role: InviteRole;
  status: InviteStatus;
  invited_by: string;
  created_at: string;
  accepted_at: string | null;
  household?: { name: string } | null;
}

export interface Budget {
  id: string;
  household_id: string;
  category_id: string;
  month: string;
  amount: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}
