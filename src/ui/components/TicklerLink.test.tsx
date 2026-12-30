import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { COMPANY_ARRIVAL_MS, useCompanyArrivalWatch } from "../host/shims";
import { TicklerLink } from "./TicklerLink";
import { TEST_COMPANY_ID, installTestBridge } from "../../test/bridge";

describe("TicklerLink", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function stubAssign() {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    return assign;
  }

  it("renders a real anchor with the target href", () => {
    render(<TicklerLink to="/ACME/issues/PAP-1">Open</TicklerLink>);
    expect(screen.getByRole("link", { name: "Open" })).toHaveAttribute(
      "href",
      "/ACME/issues/PAP-1",
    );
  });

  it("navigates in-app when the target is the current company", async () => {
    const { navigate } = installTestBridge();
    const assign = stubAssign();

    render(
      <TicklerLink to="/ACME/issues/PAP-1" companyId={TEST_COMPANY_ID}>
        Open
      </TicklerLink>,
    );
    await userEvent.click(screen.getByRole("link", { name: "Open" }));

    expect(navigate).toHaveBeenCalledWith("/ACME/issues/PAP-1");
    expect(assign).not.toHaveBeenCalled();
  });

  /** The toolbar button's half: it reports the company the host is showing. */
  function Watch() {
    useCompanyArrivalWatch();
    return null;
  }

  function crossCompanyClick(watch: boolean) {
    render(
      <>
        {watch && <Watch />}
        <TicklerLink to="/OTHER/issues/OTH-1" companyId="company-2">
          Open
        </TicklerLink>
      </>,
    );
    fireEvent.click(screen.getByRole("link", { name: "Open" }));
  }

  it("goes to another company in-app and leaves it there once the host has followed", () => {
    vi.useFakeTimers();
    const { navigate } = installTestBridge();
    const reload = vi.fn();
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, pathname: "/OTHER/issues/OTH-1", assign, reload });
    crossCompanyClick(true);
    expect(navigate).toHaveBeenCalledWith("/OTHER/issues/OTH-1");

    installTestBridge({ companyId: "company-2", companyPrefix: "OTHER" });
    render(<Watch />);
    vi.advanceTimersByTime(COMPANY_ARRIVAL_MS);
    expect(assign).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it("reloads when the host's chrome stays on the old company", () => {
    vi.useFakeTimers();
    installTestBridge();
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, pathname: "/OTHER/issues/OTH-1", reload });
    crossCompanyClick(true);
    vi.advanceTimersByTime(COMPANY_ARRIVAL_MS);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not reload when the reader has since gone somewhere else", () => {
    vi.useFakeTimers();
    installTestBridge();
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, pathname: "/ACME/tickler", reload });
    crossCompanyClick(true);
    vi.advanceTimersByTime(COMPANY_ARRIVAL_MS);
    expect(reload).not.toHaveBeenCalled();
  });

  it("does a full document load on a host that would re-prefix the path", () => {
    const { navigate } = installTestBridge({ resolveHref: (to) => `/ACME${to}` });
    const assign = stubAssign();
    crossCompanyClick(true);
    expect(assign).toHaveBeenCalledWith("/OTHER/issues/OTH-1");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("does a full document load when nothing is mounted to check the arrival", () => {
    const { navigate } = installTestBridge();
    const assign = stubAssign();
    crossCompanyClick(false);
    expect(assign).toHaveBeenCalledWith("/OTHER/issues/OTH-1");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("treats a link without companyId as same-company", async () => {
    const { navigate } = installTestBridge();
    const assign = stubAssign();

    render(<TicklerLink to="/ACME/projects">Projects</TicklerLink>);
    await userEvent.click(screen.getByRole("link", { name: "Projects" }));

    expect(navigate).toHaveBeenCalledWith("/ACME/projects");
    expect(assign).not.toHaveBeenCalled();
  });

  it("leaves modifier clicks to the browser", async () => {
    const { navigate } = installTestBridge();
    const assign = stubAssign();

    render(
      <TicklerLink to="/OTHER/issues/OTH-1" companyId="company-2">
        Open
      </TicklerLink>,
    );
    // fireEvent rather than userEvent: the modifier must be on the click event
    // itself, which is what TicklerLink inspects before calling preventDefault.
    fireEvent.click(screen.getByRole("link", { name: "Open" }), { metaKey: true });

    expect(navigate).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });
});
