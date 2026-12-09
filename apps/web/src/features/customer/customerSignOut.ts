export async function confirmCustomerSignOut(actions: { logout(): Promise<void>; clearSession(): void; navigate(): void }): Promise<void> {
  await actions.logout();
  actions.clearSession();
  actions.navigate();
}
