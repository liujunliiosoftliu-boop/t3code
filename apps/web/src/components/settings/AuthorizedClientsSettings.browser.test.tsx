import {
  AuthStandardClientScopes,
  AuthSessionId,
  EnvironmentId,
  managedCapabilityDenial,
  type ManagedPolicySummary,
} from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { AuthorizedClientsHeaderAction } from "./AuthorizedClientsSettings";

const localId = EnvironmentId.make("local");
const serviceId = EnvironmentId.make("service");

const state = vi.hoisted(() => ({
  primaryEnvironmentId: null as string | null,
  policies: new Map<string, unknown>(),
  createPairingCredential: vi.fn(),
}));

vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  usePrimaryEnvironmentId: (() => state.primaryEnvironmentId) as never,
}));
vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useServerConfigs: (() =>
    new Map(
      [...state.policies].map(([environmentId, managedPolicy]) => [
        environmentId,
        { managedPolicy },
      ]),
    )) as never,
}));
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => state.createPairingCredential) as never,
}));
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  readEnvironmentScope: (() => true) as never,
}));

const remoteClientsOff: ManagedPolicySummary = {
  organization: "Example Corp",
  lockedSettings: [],
  limits: { clients: ["desktop"] },
};

function setup(policies: ReadonlyArray<readonly [EnvironmentId, ManagedPolicySummary]>) {
  state.primaryEnvironmentId = localId;
  state.policies = new Map(policies);
}

const renderHeader = (environmentId: EnvironmentId) =>
  render(
    <AuthorizedClientsHeaderAction
      environmentId={environmentId}
      onPairingLinkCreated={() => {}}
      clientSessions={null}
      isRevokingOtherClients={false}
      onRevokeOtherClients={() => {}}
      delegatableScopes={[]}
    />,
  );

describe("AuthorizedClientsHeaderAction", () => {
  const denial = managedCapabilityDenial(remoteClientsOff, "remoteClients")!;

  it("follows the selected service's policy, not the primary's", async () => {
    setup([[serviceId, remoteClientsOff]]);
    await using screen = await renderHeader(serviceId);

    await expect.element(screen.getByRole("group", { name: denial })).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Create link" })).toBeDisabled();
  });

  it("creates the link when Enter is pressed in the client label field", async () => {
    setup([]);
    state.createPairingCredential.mockReset();
    state.createPairingCredential.mockReturnValue(new Promise(() => {}));
    await using screen = await render(
      <AuthorizedClientsHeaderAction
        environmentId={localId}
        onPairingLinkCreated={() => {}}
        clientSessions={[
          {
            sessionId: AuthSessionId.make("desktop"),
            subject: "desktop-bootstrap",
            scopes: AuthStandardClientScopes,
            method: "bearer-access-token",
            current: true,
            connected: true,
            client: { deviceType: "desktop" },
            issuedAt: "2026-01-01T00:00:00Z",
            expiresAt: "2027-01-01T00:00:00Z",
            lastConnectedAt: null,
          },
        ]}
        isRevokingOtherClients={false}
        onRevokeOtherClients={() => {}}
        delegatableScopes={[...AuthStandardClientScopes]}
      />,
    );
    await screen.getByRole("button", { name: "Create link" }).click();
    const label = screen.getByPlaceholder("e.g. Living room iPad");
    const user = screen.getByRole("combobox", { name: /Pairing user ID/ });
    await user.fill("bad id");
    await label.click();
    await userEvent.keyboard("{Enter}");
    expect(state.createPairingCredential).not.toHaveBeenCalled();
    await user.fill("张三");
    await label.click();
    await userEvent.keyboard("iPad{Enter}");

    await vi.waitFor(() => expect(state.createPairingCredential).toHaveBeenCalledTimes(1));
    expect(state.createPairingCredential).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({ userId: "张三", label: "iPad" }),
      }),
    );
  });
});
