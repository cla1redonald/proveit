/**
 * Guards the trust boundary of the runtime smoke gate.
 *
 * For the `deployment_status` event GitHub runs the workflow file from the DEPLOYED
 * commit, and a pull request's preview deploy fires it. So a pull request controls that
 * whole file, and any secret the file names is readable by the pull request. The rule:
 * a workflow triggered by `deployment_status` names no secret and no environment, and it
 * reads smoke.conf and the gate script from the default branch.
 *
 * ProveIt has no authenticated smoke tier. If one is added, it must live in
 * runtime-smoke-authed.yml (triggered by `workflow_run`, bound to the `smoke-authed`
 * environment), never in smoke.conf alone. These tests fail if that is done by halves.
 */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const repoRoot = path.resolve(__dirname, "../../..");
const workflowDir = path.join(repoRoot, ".github/workflows");
const gateDir = path.join(repoRoot, ".shipit-gates");

/** Drop YAML comments so prose about secrets in a header does not count as a reference. */
function stripComments(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/(^|\s)#.*$/, ""))
    .join("\n");
}

function workflows(): { name: string; code: string }[] {
  return readdirSync(workflowDir)
    .filter((f) => /\.ya?ml$/.test(f))
    .map((f) => ({
      name: f,
      code: stripComments(readFileSync(path.join(workflowDir, f), "utf8")),
    }));
}

/** Uncommented KEY=value lines of smoke.conf, with any trailing comment removed. */
function smokeConf(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of readFileSync(path.join(gateDir, "smoke.conf"), "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2].replace(/\s+#.*$/, "").trim();
  }
  return out;
}

const SECRET_REF = /\bsecrets\s*(\.|\[)/;
const usesDeploymentStatus = (code: string) => /\bdeployment_status\b/.test(code.split(/^jobs:/m)[0]);

describe("runtime smoke workflow holds no secret", () => {
  const all = workflows();
  const smoke = all.find((w) => w.name === "runtime-smoke.yml");

  it("runtime-smoke.yml exists and is triggered by deployment_status", () => {
    expect(smoke).toBeDefined();
    expect(usesDeploymentStatus(smoke!.code)).toBe(true);
  });

  it("no deployment_status workflow references a secret", () => {
    const offenders = all
      .filter((w) => usesDeploymentStatus(w.code) && SECRET_REF.test(w.code))
      .map((w) => w.name);
    expect(offenders).toEqual([]);
  });

  it("no deployment_status workflow binds a job to an environment", () => {
    const offenders = all
      .filter((w) => usesDeploymentStatus(w.code) && /^\s+environment:/m.test(w.code))
      .map((w) => w.name);
    expect(offenders).toEqual([]);
  });

  it("runtime-smoke.yml checks out the default branch, not the deployed commit", () => {
    const refs = [...smoke!.code.matchAll(/^\s+ref:\s*(.+)$/gm)].map((m) => m[1].trim());
    expect(refs).toEqual(["${{ github.event.repository.default_branch }}"]);
    expect(smoke!.code).toMatch(/persist-credentials:\s*false/);
  });

  it("runtime-smoke.yml runs the unauthenticated tiers only", () => {
    const tiers = smoke!.code.match(/SHIPIT_SMOKE_TIERS:\s*(\S+)/)?.[1] ?? "";
    expect(tiers.split(",")).not.toContain("authed");
    expect(smoke!.code).not.toMatch(/SHIPIT_SMOKE_AUTH_TOKEN/);
  });
});

describe("an authed smoke tier cannot be added by halves", () => {
  const conf = smokeConf();
  const authedKeys = Object.keys(conf).filter(
    (k) => k.startsWith("SHIPIT_SMOKE_AUTH_") && conf[k] !== "",
  );
  const authedWorkflow = path.join(workflowDir, "runtime-smoke-authed.yml");

  it("smoke.conf sets SHIPIT_SMOKE_AUTH_* only if the environment-bound workflow is installed", () => {
    if (authedKeys.length === 0) return;
    expect(existsSync(authedWorkflow)).toBe(true);
    expect(existsSync(path.join(gateDir, "smoke-authed-target.sh"))).toBe(true);
    expect(conf.SHIPIT_SMOKE_AUTH_ORIGIN ?? "").toMatch(/^https:\/\//);
  });

  it("smoke.conf does not override the tiers the workflow chose", () => {
    expect(conf).not.toHaveProperty("SHIPIT_SMOKE_TIERS");
  });

  it("if runtime-smoke-authed.yml exists, every job that names a secret is bound to smoke-authed", () => {
    if (!existsSync(authedWorkflow)) return;
    const code = stripComments(readFileSync(authedWorkflow, "utf8"));
    expect(code).toMatch(/\bworkflow_run\b/);
    const jobs = code.split(/^jobs:/m)[1]?.split(/^ {2}(?=[A-Za-z0-9_-]+:\s*$)/m) ?? [];
    for (const job of jobs) {
      if (SECRET_REF.test(job)) expect(job).toMatch(/^\s+environment:\s*smoke-authed\s*$/m);
    }
  });

  it("the smoke token is named in no workflow other than runtime-smoke-authed.yml", () => {
    const offenders = workflows()
      .filter((w) => w.name !== "runtime-smoke-authed.yml" && /SHIPIT_SMOKE_AUTH_TOKEN/.test(w.code))
      .map((w) => w.name);
    expect(offenders).toEqual([]);
  });
});
