export class LatestRequest {
  private active?: AbortController;

  begin(): AbortController {
    this.active?.abort();
    this.active = new AbortController();
    return this.active;
  }

  isCurrent(controller: AbortController): boolean {
    return this.active === controller && !controller.signal.aborted;
  }

  cancel(controller: AbortController): void {
    controller.abort();
    if (this.active === controller) this.active = undefined;
  }
}
