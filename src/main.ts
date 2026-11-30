import { supabase } from "./lib/supabase";
import type {
  Budget,
  Category,
  Household,
  HouseholdInvite,
  HouseholdMember,
  InviteRole,
  Transaction,
  TransactionType,
} from "./lib/types";
import {
  acceptHouseholdInvite,
  addTransaction,
  cancelHouseholdInvite,
  createHousehold,
  createHouseholdInvite,
  declineHouseholdInvite,
  deleteBudget,
  deleteTransaction,
  listBudgets,
  listCategories,
  listHouseholdInvites,
  listHouseholdMembers,
  listHouseholds,
  listPendingInvites,
  listTransactions,
  removeHouseholdMember,
  updateMemberRole,
  upsertBudget,
} from "./lib/db";
import "./style.css";

const app = document.querySelector<HTMLDivElement>("#app")!;
if (!app) throw new Error("#app not found");

type AuthMode = "signin" | "signup";

interface State {
  user: { id: string; email: string | null } | null;
  authMode: AuthMode;
  authEmail: string;
  authPassword: string;
  authError: string | null;
  authBusy: boolean;

  households: Household[];
  selectedHouseholdId: string | null;
  categories: Category[];
  transactions: Transaction[];
  members: HouseholdMember[];
  householdInvites: HouseholdInvite[];
  pendingInvites: HouseholdInvite[];
  budgets: Budget[];
  budgetDrafts: Record<string, string>;
  budgetBusy: boolean;
  budgetError: string | null;
  dataError: string | null;
  dataBusy: boolean;

  newHouseholdName: string;
  inviteEmail: string;
  inviteRole: InviteRole;
  inviteBusy: boolean;
  inviteError: string | null;
  transactionType: TransactionType;
  transactionAmount: string;
  transactionCategoryId: string;
  transactionDate: string;
  transactionNote: string;
  monthFilter: string;
}

const state: State = {
  user: null,
  authMode: "signin",
  authEmail: "",
  authPassword: "",
  authError: null,
  authBusy: false,

  households: [],
  selectedHouseholdId: null,
  categories: [],
  transactions: [],
  members: [],
  householdInvites: [],
  pendingInvites: [],
  budgets: [],
  budgetDrafts: {},
  budgetBusy: false,
  budgetError: null,
  dataError: null,
  dataBusy: false,

  newHouseholdName: "",
  inviteEmail: "",
  inviteRole: "member",
  inviteBusy: false,
  inviteError: null,
  transactionType: "expense",
  transactionAmount: "",
  transactionCategoryId: "",
  transactionDate: new Date().toISOString().slice(0, 10),
  transactionNote: "",
  monthFilter: new Date().toISOString().slice(0, 7),
};

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function money(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(value);
}

function selectedHousehold(): Household | undefined {
  return state.households.find((household) => household.id === state.selectedHouseholdId);
}

function currentUserRole(): InviteRole | null {
  return state.members.find((member) => member.user_id === state.user?.id)?.role ?? null;
}

function isHouseholdOwner(): boolean {
  return currentUserRole() === "owner";
}

function filteredTransactions(): Transaction[] {
  return state.transactions.filter((transaction) => transaction.occurred_on.startsWith(state.monthFilter));
}

function summary() {
  const income = filteredTransactions()
    .filter((transaction) => transaction.type === "income")
    .reduce((total, transaction) => total + Number(transaction.amount), 0);
  const expense = filteredTransactions()
    .filter((transaction) => transaction.type === "expense")
    .reduce((total, transaction) => total + Number(transaction.amount), 0);
  return { income, expense, net: income - expense };
}

async function loadHouseholds(): Promise<void> {
  state.dataBusy = true;
  state.dataError = null;
  render();
  try {
    const [households, pendingInvites] = await Promise.all([
      listHouseholds(),
      listPendingInvites(state.user?.email ?? undefined),
    ]);
    state.households = households;
    state.pendingInvites = pendingInvites;
    if (!state.selectedHouseholdId && households.length) {
      state.selectedHouseholdId = households[0].id;
    }
    await loadHouseholdData();
  } catch (error) {
    state.dataError = error instanceof Error ? error.message : "Could not load households.";
  } finally {
    state.dataBusy = false;
    render();
  }
}

async function loadHouseholdData(): Promise<void> {
  const householdId = state.selectedHouseholdId;
  if (!householdId) {
    state.categories = [];
    state.transactions = [];
    state.members = [];
    state.householdInvites = [];
    state.budgets = [];
    state.budgetDrafts = {};
    render();
    return;
  }
  state.dataBusy = true;
  render();
  try {
    const [categories, transactions, members, invites, budgets] = await Promise.all([
      listCategories(householdId),
      listTransactions(householdId),
      listHouseholdMembers(householdId),
      listHouseholdInvites(householdId),
      listBudgets(householdId, state.monthFilter + "-01"),
    ]);
    state.categories = categories;
    state.transactions = transactions;
    state.members = members;
    state.householdInvites = invites;
    state.budgets = budgets;
    state.budgetDrafts = Object.fromEntries(
      budgets.map((budget) => [budget.category_id, String(budget.amount)]),
    );
    if (!state.transactionCategoryId && categories.length) {
      const first = categories.find((category) => category.type === state.transactionType);
      state.transactionCategoryId = first?.id ?? categories[0].id;
    }
  } catch (error) {
    state.dataError = error instanceof Error ? error.message : "Could not load household data.";
  } finally {
    state.dataBusy = false;
    render();
  }
}

async function handleAuthSubmit(event: Event): Promise<void> {
  event.preventDefault();
  if (!supabase) return;
  state.authBusy = true;
  state.authError = null;
  render();

  try {
    if (state.authMode === "signin") {
      const { error } = await supabase.auth.signInWithPassword({
        email: state.authEmail,
        password: state.authPassword,
      });
      if (error) throw error;
    } else {
      const { error } = await supabase.auth.signUp({
        email: state.authEmail,
        password: state.authPassword,
      });
      if (error) throw error;
    }
  } catch (error) {
    state.authError = error instanceof Error ? error.message : "Authentication failed.";
  } finally {
    state.authBusy = false;
    render();
  }
}

async function handleCreateHousehold(event: Event): Promise<void> {
  event.preventDefault();
  if (!state.newHouseholdName.trim()) return;
  state.dataBusy = true;
  state.dataError = null;
  render();
  try {
    const household = await createHousehold(state.newHouseholdName.trim());
    state.households.push(household);
    state.selectedHouseholdId = household.id;
    state.newHouseholdName = "";
    await loadHouseholdData();
  } catch (error) {
    state.dataError = error instanceof Error ? error.message : "Could not create household.";
  } finally {
    state.dataBusy = false;
    render();
  }
}

async function handleCreateInvite(event: Event): Promise<void> {
  event.preventDefault();
  if (!state.selectedHouseholdId || !state.inviteEmail.trim()) return;

  state.inviteBusy = true;
  state.inviteError = null;
  render();
  try {
    await createHouseholdInvite(
      state.selectedHouseholdId,
      state.inviteEmail.trim(),
      state.inviteRole,
    );
    state.inviteEmail = "";
    state.householdInvites = await listHouseholdInvites(state.selectedHouseholdId);
  } catch (error) {
    state.inviteError = error instanceof Error ? error.message : "Could not send invitation.";
  } finally {
    state.inviteBusy = false;
    render();
  }
}

async function handleAcceptInvite(inviteId: string): Promise<void> {
  state.dataBusy = true;
  state.dataError = null;
  render();
  try {
    await acceptHouseholdInvite(inviteId);
    state.pendingInvites = await listPendingInvites(state.user?.email ?? undefined);
    await loadHouseholds();
    const accepted = state.pendingInvites.find((invite) => invite.id === inviteId);
    if (accepted) state.selectedHouseholdId = accepted.household_id;
    await loadHouseholdData();
  } catch (error) {
    state.dataError = error instanceof Error ? error.message : "Could not accept invitation.";
  } finally {
    state.dataBusy = false;
    render();
  }
}

async function handleDeclineInvite(inviteId: string): Promise<void> {
  state.dataBusy = true;
  render();
  try {
    await declineHouseholdInvite(inviteId);
    state.pendingInvites = await listPendingInvites(state.user?.email ?? undefined);
  } catch (error) {
    state.dataError = error instanceof Error ? error.message : "Could not decline invitation.";
  } finally {
    state.dataBusy = false;
    render();
  }
}

async function handleCancelInvite(inviteId: string): Promise<void> {
  if (!state.selectedHouseholdId) return;
  state.dataBusy = true;
  render();
  try {
    await cancelHouseholdInvite(inviteId);
    state.householdInvites = await listHouseholdInvites(state.selectedHouseholdId);
  } catch (error) {
    state.dataError = error instanceof Error ? error.message : "Could not cancel invitation.";
  } finally {
    state.dataBusy = false;
    render();
  }
}

async function handleUpdateMemberRole(userId: string, role: InviteRole): Promise<void> {
  if (!state.selectedHouseholdId || !isHouseholdOwner()) return;
  state.dataBusy = true;
  render();
  try {
    await updateMemberRole(state.selectedHouseholdId, userId, role);
    state.members = await listHouseholdMembers(state.selectedHouseholdId);
  } catch (error) {
    state.dataError = error instanceof Error ? error.message : "Could not update member role.";
  } finally {
    state.dataBusy = false;
    render();
  }
}

async function handleRemoveMember(userId: string): Promise<void> {
  if (!state.selectedHouseholdId || !isHouseholdOwner()) return;
  state.dataBusy = true;
  render();
  try {
    await removeHouseholdMember(state.selectedHouseholdId, userId);
    state.members = await listHouseholdMembers(state.selectedHouseholdId);
  } catch (error) {
    state.dataError = error instanceof Error ? error.message : "Could not remove member.";
  } finally {
    state.dataBusy = false;
    render();
  }
}

async function handleSaveBudget(categoryId: string): Promise<void> {
  if (!state.selectedHouseholdId || !state.user) return;
  const amount = Number(state.budgetDrafts[categoryId]);
  if (!Number.isFinite(amount) || amount <= 0) {
    state.budgetError = "Enter a valid budget amount.";
    render();
    return;
  }

  state.budgetBusy = true;
  state.budgetError = null;
  render();
  try {
    const budget = await upsertBudget({
      householdId: state.selectedHouseholdId,
      categoryId,
      month: state.monthFilter + "-01",
      amount,
      userId: state.user.id,
    });
    const existing = state.budgets.findIndex((item) => item.id === budget.id);
    if (existing >= 0) state.budgets[existing] = budget;
    else state.budgets.push(budget);
  } catch (error) {
    state.budgetError = error instanceof Error ? error.message : "Could not save budget.";
  } finally {
    state.budgetBusy = false;
    render();
  }
}

async function handleDeleteBudget(id: string): Promise<void> {
  state.budgetBusy = true;
  render();
  try {
    await deleteBudget(id);
    state.budgets = state.budgets.filter((budget) => budget.id !== id);
  } catch (error) {
    state.budgetError = error instanceof Error ? error.message : "Could not delete budget.";
  } finally {
    state.budgetBusy = false;
    render();
  }
}

async function handleAddTransaction(event: Event): Promise<void> {
  event.preventDefault();
  if (!state.selectedHouseholdId || !state.user) return;
  const amount = Number(state.transactionAmount);
  if (!Number.isFinite(amount) || amount <= 0) {
    state.dataError = "Enter a valid amount.";
    render();
    return;
  }

  state.dataBusy = true;
  state.dataError = null;
  render();
  try {
    const transaction = await addTransaction({
      householdId: state.selectedHouseholdId,
      userId: state.user.id,
      type: state.transactionType,
      amount,
      categoryId: state.transactionCategoryId || null,
      occurredOn: state.transactionDate,
      note: state.transactionNote.trim() || null,
    });
    state.transactions.unshift(transaction);
    state.transactionAmount = "";
    state.transactionNote = "";
  } catch (error) {
    state.dataError = error instanceof Error ? error.message : "Could not add transaction.";
  } finally {
    state.dataBusy = false;
    render();
  }
}

async function handleDeleteTransaction(id: string): Promise<void> {
  state.dataBusy = true;
  render();
  try {
    await deleteTransaction(id);
    state.transactions = state.transactions.filter((transaction) => transaction.id !== id);
  } catch (error) {
    state.dataError = error instanceof Error ? error.message : "Could not delete transaction.";
  } finally {
    state.dataBusy = false;
    render();
  }
}

function renderAuth(): void {
  app.innerHTML = `
    <main class="auth-shell">
      <section class="auth-card">
        <h1>Household Finance Tracker</h1>
        <p>Sign in to manage shared household money.</p>
        ${state.authError ? `<p class="error">${escapeHtml(state.authError)}</p>` : ""}
        <form id="authForm">
          <label>Email<input id="authEmail" type="email" value="${escapeHtml(state.authEmail)}" required /></label>
          <label>Password<input id="authPassword" type="password" value="${escapeHtml(state.authPassword)}" required minlength="6" /></label>
          <button type="submit" ${state.authBusy ? "disabled" : ""}>
            ${state.authMode === "signin" ? "Sign in" : "Create account"}
          </button>
        </form>
        <button type="button" class="link" id="toggleAuthMode">
          ${state.authMode === "signin" ? "Need an account? Sign up" : "Already have an account? Sign in"}
        </button>
        ${
          !supabase
            ? `<div class="setup">
                <h2>Supabase setup required</h2>
                <p>Create a Supabase project, then add <code>.env.local</code>:</p>
                <pre>VITE_SUPABASE_URL=...
VITE_SUPABASE_ANON_KEY=...</pre>
                <p>Then run <code>npm run dev</code> again.</p>
              </div>`
            : ""
        }
      </section>
    </main>
  `;

  const form = document.getElementById("authForm");
  form?.addEventListener("submit", (event) => void handleAuthSubmit(event));

  document.getElementById("authEmail")?.addEventListener("input", (event) => {
    state.authEmail = (event.target as HTMLInputElement).value;
  });
  document.getElementById("authPassword")?.addEventListener("input", (event) => {
    state.authPassword = (event.target as HTMLInputElement).value;
  });
  document.getElementById("toggleAuthMode")?.addEventListener("click", () => {
    state.authMode = state.authMode === "signin" ? "signup" : "signin";
    state.authError = null;
    render();
  });
}

function renderApp(): void {
  const household = selectedHousehold();
  const totals = summary();
  const categoriesForType = state.categories.filter((category) => category.type === state.transactionType);

  app.innerHTML = `
    <main class="app-shell">
      <header class="topbar">
        <div>
          <h1>Household Finance Tracker</h1>
          <p>${escapeHtml(state.user?.email ?? "")}</p>
        </div>
        <button id="signOut" type="button">Sign out</button>
      </header>

      ${state.dataError ? `<p class="error">${escapeHtml(state.dataError)}</p>` : ""}

      ${
        state.pendingInvites.length
          ? `<section class="panel">
              <h2>Pending invitations</h2>
              <ul class="invite-list">
                ${state.pendingInvites
                  .map(
                    (invite) => `
                      <li>
                        <div>
                          <strong>${escapeHtml(invite.household?.name ?? "Household")}</strong>
                          <span>${escapeHtml(invite.email)} · ${escapeHtml(invite.role)}</span>
                        </div>
                        <div class="row">
                          <button type="button" data-accept-invite="${invite.id}">Accept</button>
                          <button type="button" data-decline-invite="${invite.id}">Decline</button>
                        </div>
                      </li>
                    `,
                  )
                  .join("")}
              </ul>
            </section>`
          : ""
      }

      <section class="panel">
        <h2>Household</h2>
        <div class="row">
          <select id="householdSelect">
            ${state.households
              .map(
                (item) =>
                  `<option value="${item.id}" ${item.id === state.selectedHouseholdId ? "selected" : ""}>${escapeHtml(item.name)}</option>`,
              )
              .join("")}
          </select>
          <form id="createHouseholdForm" class="inline-form">
            <input id="newHouseholdName" placeholder="New household name" value="${escapeHtml(state.newHouseholdName)}" />
            <button type="submit" ${state.dataBusy ? "disabled" : ""}>Create</button>
          </form>
        </div>
      </section>

      ${
        !household
          ? `<section class="panel"><p>Create or select a household to begin.</p></section>`
          : `
            <section class="panel">
              <h2>Members</h2>
              <ul class="member-list">
                ${state.members
                  .map(
                    (member) => `
                      <li>
                        <div>
                          <strong>${escapeHtml(member.email)}</strong>
                          <span>${escapeHtml(member.role)}</span>
                        </div>
                        ${
                          isHouseholdOwner() && member.user_id !== state.user?.id
                            ? `<div class="row">
                                <select data-member-role="${member.user_id}">
                                  <option value="member" ${member.role === "member" ? "selected" : ""}>Member</option>
                                  <option value="owner" ${member.role === "owner" ? "selected" : ""}>Owner</option>
                                </select>
                                <button type="button" data-remove-member="${member.user_id}">Remove</button>
                              </div>`
                            : ""
                        }
                      </li>
                    `,
                  )
                  .join("")}
              </ul>

              <h3>Invite member</h3>
              ${state.inviteError ? `<p class="error">${escapeHtml(state.inviteError)}</p>` : ""}
              <form id="inviteForm" class="inline-form">
                <input id="inviteEmail" type="email" placeholder="Email address" value="${escapeHtml(state.inviteEmail)}" required />
                <select id="inviteRole">
                  <option value="member" ${state.inviteRole === "member" ? "selected" : ""}>Member</option>
                  <option value="owner" ${state.inviteRole === "owner" ? "selected" : ""}>Owner</option>
                </select>
                <button type="submit" ${state.inviteBusy ? "disabled" : ""}>Send invite</button>
              </form>

              ${
                state.householdInvites.filter((invite) => invite.status === "pending").length
                  ? `<h3>Pending invitations</h3>
                     <ul class="invite-list">
                       ${state.householdInvites
                         .filter((invite) => invite.status === "pending")
                         .map(
                           (invite) => `
                             <li>
                               <div>
                                 <strong>${escapeHtml(invite.email)}</strong>
                                 <span>${escapeHtml(invite.role)}</span>
                               </div>
                               <button type="button" data-cancel-invite="${invite.id}">Cancel</button>
                             </li>
                           `,
                         )
                         .join("")}
                     </ul>`
                  : ""
              }
            </section>

            <section class="summary-grid">
              <article class="summary-card"><span>Income</span><strong>${money(totals.income)}</strong></article>
              <article class="summary-card"><span>Expenses</span><strong>${money(totals.expense)}</strong></article>
              <article class="summary-card"><span>Net</span><strong>${money(totals.net)}</strong></article>
            </section>

            <section class="panel">
              <div class="row between">
                <h2>Add transaction</h2>
                <label class="month-picker">Month
                  <input id="monthFilter" type="month" value="${escapeHtml(state.monthFilter)}" />
                </label>
              </div>
              <form id="transactionForm" class="transaction-form">
                <select id="transactionType">
                  <option value="expense" ${state.transactionType === "expense" ? "selected" : ""}>Expense</option>
                  <option value="income" ${state.transactionType === "income" ? "selected" : ""}>Income</option>
                </select>
                <input id="transactionAmount" type="number" min="0.01" step="0.01" placeholder="Amount" value="${escapeHtml(state.transactionAmount)}" required />
                <select id="transactionCategory">
                  ${categoriesForType
                    .map(
                      (category) =>
                        `<option value="${category.id}" ${category.id === state.transactionCategoryId ? "selected" : ""}>${escapeHtml(category.name)}</option>`,
                    )
                    .join("")}
                </select>
                <input id="transactionDate" type="date" value="${escapeHtml(state.transactionDate)}" required />
                <input id="transactionNote" placeholder="Note" value="${escapeHtml(state.transactionNote)}" />
                <button type="submit" ${state.dataBusy ? "disabled" : ""}>Add</button>
              </form>
            </section>

            <section class="panel">
              <h2>Budgets</h2>
              ${state.budgetError ? `<p class="error">${escapeHtml(state.budgetError)}</p>` : ""}
              <p>Set monthly budgets for expense categories.</p>
              <div class="budget-list">
                ${state.categories
                  .filter((category) => category.type === "expense")
                  .map((category) => {
                    const budget = state.budgets.find((item) => item.category_id === category.id);
                    const spent = filteredTransactions()
                      .filter(
                        (transaction) =>
                          transaction.type === "expense" && transaction.category_id === category.id,
                      )
                      .reduce((total, transaction) => total + Number(transaction.amount), 0);
                    const draft = state.budgetDrafts[category.id] ?? "";
                    const percent = budget && budget.amount > 0 ? Math.min(100, (spent / Number(budget.amount)) * 100) : 0;
                    const over = Boolean(budget && spent > Number(budget.amount));
                    return `
                      <div class="budget-row">
                        <div class="budget-head">
                          <strong>${escapeHtml(category.name)}</strong>
                          <span>${money(spent)} / ${budget ? money(Number(budget.amount)) : "No budget"}</span>
                        </div>
                        <div class="budget-controls">
                          <input type="number" min="0.01" step="0.01" placeholder="Budget amount" data-budget-input="${category.id}" value="${escapeHtml(draft)}" />
                          <button type="button" data-save-budget="${category.id}" ${state.budgetBusy ? "disabled" : ""}>Save</button>
                          ${
                            budget
                              ? `<button type="button" data-delete-budget="${budget.id}" ${state.budgetBusy ? "disabled" : ""}>Remove</button>`
                              : ""
                          }
                        </div>
                        ${
                          budget
                            ? `<div class="progress"><div class="progress-bar ${over ? "over" : ""}" style="width: ${percent}%"></div></div>
                               <small class="${over ? "expense" : "income"}">
                                 ${over ? `Over by ${money(spent - Number(budget.amount))}` : `${money(Number(budget.amount) - spent)} remaining`}
                               </small>`
                            : ""
                        }
                      </div>
                    `;
                  })
                  .join("")}
              </div>
            </section>

            <section class="panel">
              <h2>Transactions</h2>
              ${
                filteredTransactions().length
                  ? `<ul class="transaction-list">
                      ${filteredTransactions()
                        .map(
                          (transaction) => `
                            <li>
                              <div>
                                <strong>${escapeHtml(transaction.type)}</strong>
                                <span>${escapeHtml(transaction.category?.name ?? "Uncategorized")}</span>
                                ${transaction.note ? `<small>${escapeHtml(transaction.note)}</small>` : ""}
                              </div>
                              <div class="transaction-meta">
                                <span>${escapeHtml(transaction.occurred_on)}</span>
                                <strong class="${transaction.type}">${money(Number(transaction.amount))}</strong>
                                <button type="button" data-delete="${transaction.id}">Delete</button>
                              </div>
                            </li>
                          `,
                        )
                        .join("")}
                    </ul>`
                  : `<p>No transactions for this month.</p>`
              }
            </section>
          `
      }
    </main>
  `;

  document.getElementById("signOut")?.addEventListener("click", async () => {
    await supabase?.auth.signOut();
  });

  document.getElementById("householdSelect")?.addEventListener("change", (event) => {
    state.selectedHouseholdId = (event.target as HTMLSelectElement).value;
    void loadHouseholdData();
  });

  const createForm = document.getElementById("createHouseholdForm");
  createForm?.addEventListener("submit", (event) => void handleCreateHousehold(event));
  document.getElementById("newHouseholdName")?.addEventListener("input", (event) => {
    state.newHouseholdName = (event.target as HTMLInputElement).value;
  });

  const transactionForm = document.getElementById("transactionForm");
  transactionForm?.addEventListener("submit", (event) => void handleAddTransaction(event));

  document.getElementById("transactionType")?.addEventListener("change", (event) => {
    state.transactionType = (event.target as HTMLSelectElement).value as TransactionType;
    const first = state.categories.find((category) => category.type === state.transactionType);
    state.transactionCategoryId = first?.id ?? "";
    render();
  });
  document.getElementById("transactionAmount")?.addEventListener("input", (event) => {
    state.transactionAmount = (event.target as HTMLInputElement).value;
  });
  document.getElementById("transactionCategory")?.addEventListener("change", (event) => {
    state.transactionCategoryId = (event.target as HTMLSelectElement).value;
  });
  document.getElementById("transactionDate")?.addEventListener("change", (event) => {
    state.transactionDate = (event.target as HTMLInputElement).value;
  });
  document.getElementById("transactionNote")?.addEventListener("input", (event) => {
    state.transactionNote = (event.target as HTMLInputElement).value;
  });
  document.getElementById("monthFilter")?.addEventListener("change", (event) => {
    state.monthFilter = (event.target as HTMLInputElement).value;
    void loadHouseholdData();
  });

  document.querySelectorAll<HTMLButtonElement>("[data-delete]").forEach((button) => {
    button.addEventListener("click", () => {
      const id = button.dataset.delete;
      if (id) void handleDeleteTransaction(id);
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-accept-invite]").forEach((button) => {
    button.addEventListener("click", () => {
      const id = button.dataset.acceptInvite;
      if (id) void handleAcceptInvite(id);
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-decline-invite]").forEach((button) => {
    button.addEventListener("click", () => {
      const id = button.dataset.declineInvite;
      if (id) void handleDeclineInvite(id);
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-cancel-invite]").forEach((button) => {
    button.addEventListener("click", () => {
      const id = button.dataset.cancelInvite;
      if (id) void handleCancelInvite(id);
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-remove-member]").forEach((button) => {
    button.addEventListener("click", () => {
      const userId = button.dataset.removeMember;
      if (userId) void handleRemoveMember(userId);
    });
  });

  document.querySelectorAll<HTMLInputElement>("[data-budget-input]").forEach((input) => {
    input.addEventListener("input", () => {
      const categoryId = input.dataset.budgetInput;
      if (categoryId) state.budgetDrafts[categoryId] = input.value;
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-save-budget]").forEach((button) => {
    button.addEventListener("click", () => {
      const categoryId = button.dataset.saveBudget;
      if (categoryId) void handleSaveBudget(categoryId);
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-delete-budget]").forEach((button) => {
    button.addEventListener("click", () => {
      const id = button.dataset.deleteBudget;
      if (id) void handleDeleteBudget(id);
    });
  });

  document.querySelectorAll<HTMLSelectElement>("[data-member-role]").forEach((select) => {
    select.addEventListener("change", () => {
      const userId = select.dataset.memberRole;
      if (userId) void handleUpdateMemberRole(userId, select.value as InviteRole);
    });
  });

  const inviteForm = document.getElementById("inviteForm");
  inviteForm?.addEventListener("submit", (event) => void handleCreateInvite(event));
  document.getElementById("inviteEmail")?.addEventListener("input", (event) => {
    state.inviteEmail = (event.target as HTMLInputElement).value;
  });
  document.getElementById("inviteRole")?.addEventListener("change", (event) => {
    state.inviteRole = (event.target as HTMLSelectElement).value as InviteRole;
  });
}

function render(): void {
  if (!state.user) {
    renderAuth();
    return;
  }
  renderApp();
}

async function init(): Promise<void> {
  if (!supabase) {
    render();
    return;
  }

  const { data } = await supabase.auth.getSession();
  const session = data.session;
  state.user = session?.user ? { id: session.user.id, email: session.user.email ?? null } : null;

  supabase.auth.onAuthStateChange((_event, nextSession) => {
    state.user = nextSession?.user ? { id: nextSession.user.id, email: nextSession.user.email ?? null } : null;
    if (state.user) {
      void loadHouseholds();
    } else {
      state.households = [];
      state.selectedHouseholdId = null;
      state.categories = [];
      state.transactions = [];
      state.members = [];
      state.householdInvites = [];
      state.pendingInvites = [];
      render();
    }
  });

  if (state.user) {
    await loadHouseholds();
  } else {
    render();
  }
}

void init();
