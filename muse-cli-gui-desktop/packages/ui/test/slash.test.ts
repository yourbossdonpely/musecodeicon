import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  findModel,
  matchSlash,
  parseEffort,
  parseMode,
  parseSlash,
  resolveSlash,
  routeSkill,
  SKILL_LIST_LIMIT,
  skillListBlock,
  skillListDelta,
  skillSummary,
  skillTurn,
  slashCommands,
  SKILL_PREAMBLE,
} from "../src/model/slash.js";
import type { ModelOption, SkillEntry } from "../src/types.js";

function skill(name: string, overrides: Partial<SkillEntry> = {}): SkillEntry {
  return {
    id: `bundled:${name}`,
    name,
    displayName: name,
    description: `Does ${name} things. Use ONLY when asked.`,
    shortDescription: null,
    scope: "bundled",
    activation: "on",
    ...overrides,
  };
}

const SKILLS = [skill("plan"), skill("git"), skill("taste"), skill("compact"), skill("threejs", { id: "plugin:threejs:threejs", scope: "plugin" })];

describe("slash commands", () => {
  it("parses a leading command and its arguments, and leaves paths and bare slashes alone", () => {
    assert.deepEqual(parseSlash("/Plan  tidy the API\nand tests"), { name: "plan", args: "tidy the API\nand tests" });
    assert.deepEqual(parseSlash("  /compact "), { name: "compact", args: "" });
    assert.deepEqual(parseSlash("/plugin:threejs:threejs scene"), { name: "plugin:threejs:threejs", args: "scene" });
    assert.equal(parseSlash("/usr/bin/node crashes"), null);
    assert.equal(parseSlash("/"), null);
    assert.equal(parseSlash("fix /compact"), null);
  });

  it("lists built-ins, then a shortcut per skill, skipping names already taken", () => {
    const inThread = slashCommands(SKILLS, { inThread: true }).map((c) => c.name);
    assert.deepEqual(inThread.slice(0, 3), ["compact", "model", "effort"]);
    assert.ok(inThread.includes("plan") && inThread.includes("threejs"));
    assert.equal(inThread.filter((n) => n === "compact").length, 1, "the built-in wins over a skill of the same name");
    const home = slashCommands(SKILLS, { inThread: false }).map((c) => c.name);
    assert.ok(!home.includes("compact") && !home.includes("fork"), "thread-only commands are hidden without a thread");
  });

  it("ranks exact and prefix matches first, built-ins before skills", () => {
    const commands = slashCommands(SKILLS, { inThread: true });
    assert.deepEqual(
      matchSlash(commands, "p").map((c) => c.name),
      ["permissions", "compact", "plan"],
    );
    assert.equal(matchSlash(commands, "clear")[0]?.name, "new", "aliases match");
    assert.equal(matchSlash(commands, "thr")[0]?.name, "threejs");
    assert.deepEqual(matchSlash(commands, "zzz"), []);
  });

  it("resolves built-ins, skill shortcuts, /skill by id or name, and unknown names", () => {
    const commands = slashCommands(SKILLS, { inThread: true });
    const resolve = (text: string) => resolveSlash(parseSlash(text)!, commands, SKILLS);
    assert.deepEqual(resolve("/effort high"), { kind: "action", command: commands.find((c) => c.name === "effort"), args: "high" });
    assert.equal(resolve("/figma https://www.figma.com/design/a/b do it").kind, "action");
    assert.equal(resolve("/plan tidy").kind, "skill");
    const byId = resolve("/skill bundled:compact shrink it");
    assert.ok(byId.kind === "skill" && byId.skill.name === "compact" && byId.args === "shrink it", "a shadowed skill stays reachable");
    assert.deepEqual(resolve("/skill nope"), { kind: "unknown", name: "skill nope" });
    assert.deepEqual(resolve("/deploy now"), { kind: "unknown", name: "deploy" });
  });

  it("builds a skill turn that loads the skill, or inlines its body for user-only skills", () => {
    const plan = SKILLS[0]!;
    const loaded = skillTurn(plan, "tidy the API", "/plan tidy the API", null);
    assert.equal(loaded.displayText, "/plan tidy the API");
    assert.match(loaded.text, /read_skill with name "bundled:plan" first, then apply it to: tidy the API$/);
    const inline = skillTurn(plan, "", "/plan", "# Plan\nSteps.");
    assert.ok(inline.text.startsWith(SKILL_PREAMBLE));
    assert.match(inline.text, /<skill-body id="bundled:plan">\n# Plan\nSteps\.\n<\/skill-body>/);
    assert.match(inline.text, /conversation so far\.$/);
  });

  it("reads effort, permission and model words", () => {
    assert.equal(parseEffort("Off"), "none");
    assert.equal(parseEffort("auto"), null);
    assert.equal(parseEffort("extra high"), "xhigh");
    // Muse sends Ultra to the model as Max, so the word maps there.
    assert.equal(parseEffort("ultra"), "max");
    assert.equal(parseEffort("loud"), undefined);
    assert.equal(parseMode("full"), "allowAll");
    assert.equal(parseMode("Ask first"), "onRequest");
    assert.equal(parseMode("maybe"), undefined);
    const models = [{ modelId: "muse-spark-1.3", displayLabel: "Muse Spark 1.3" }, { modelId: "muse-max-2" , displayLabel: "Muse Max 2" }] as ModelOption[];
    const label = (id: string) => id;
    assert.equal(findModel(models, "muse max 2", label)?.modelId, "muse-max-2");
    assert.equal(findModel(models, "muse-sp", label)?.modelId, "muse-spark-1.3");
    assert.equal(findModel(models, "gpt", label), undefined);
  });

  it("gives a plugin skill its last name part as the shortcut", () => {
    const plugin = skill("plugin:threejs:threejs", { id: "plugin:threejs:threejs", scope: "plugin" });
    const commands = slashCommands([plugin], { inThread: true });
    assert.equal(commands.at(-1)?.name, "threejs");
    const byShort = resolveSlash(parseSlash("/skill threejs a scene")!, commands, [plugin]);
    assert.ok(byShort.kind === "skill" && byShort.skill.id === "plugin:threejs:threejs" && byShort.args === "a scene");
  });

  it("summarizes a long model-facing description to its first sentence", () => {
    assert.equal(skillSummary(skill("plan")), "Does plan things.");
    assert.equal(skillSummary(skill("x", { shortDescription: "Import a session" })), "Import a session");
  });
});

describe("skill routing", () => {
  const folder = (name: string, description: string): SkillEntry =>
    skill(name, { id: `folder:${name}`, scope: "folder", activation: "user-invocable-only", description });

  it("loads the skill the prompt names", () => {
    const skills = [folder("docker", "Build and run containers"), folder("python", "Write python code")];
    assert.equal(routeSkill("rebuild the docker images", skills)?.id, "folder:docker");
    assert.equal(routeSkill("write me a python script", skills)?.id, "folder:python");
  });

  it("never loads a skill the prompt does not name", () => {
    // The report: a boarding-pass build loaded a skill about quality-gate interviews, whose
    // description happened to share two words with the prompt.
    const skills = [
      folder("constraint-driven-development", "Interview the user about quality gates before building anything"),
      folder("docker", "Build and run containers"),
      folder("release", "Cut a release"),
    ];
    assert.equal(routeSkill("build a boarding pass app with a QR code and seat selection", skills), null);
    assert.equal(routeSkill("cut a release for the boarding pass app", skills)?.id, "folder:release");
  });

  it("ignores descriptions entirely", () => {
    const skills = [folder("frontend", "Design beautiful interfaces with a build pipeline and code review")];
    assert.equal(routeSkill("design a build pipeline with code review", skills), null, "description words are not a name");
  });

  it("matches hyphenated and multi-word names, but only whole names", () => {
    const skills = [folder("docker-compose", "Run multi-container apps"), folder("review", "Review a diff")];
    assert.equal(routeSkill("add a docker compose service please", skills)?.id, "folder:docker-compose");
    assert.equal(routeSkill("add a docker service please", skills), null, "half a name is not the skill");
    assert.equal(routeSkill("review the diff", skills)?.id, "folder:review");
  });

  it("prefers the longer name and sends a tie plain", () => {
    const skills = [folder("docker", "Containers"), folder("docker-compose", "Compose files")];
    assert.equal(routeSkill("docker compose up", skills)?.id, "folder:docker-compose");
    assert.equal(routeSkill("use docker", skills)?.id, "folder:docker");
    const twins = [
      skill("plan", { id: "folder:plan", scope: "folder", description: "Plan the work" }),
      skill("plan", { id: "plan-b", scope: "folder", description: "Plan the work too" }),
    ];
    assert.equal(routeSkill("plan the work", twins), null, "two skills with one name: guess nothing");
  });

  it("does not treat an instruction verb as a skill name", () => {
    // "make the sidebar blue" names no skill; a folder skill called `make` is not the topic.
    const skills = [folder("make", "GNU make targets"), folder("build", "Build pipelines")];
    assert.equal(routeSkill("make the sidebar blue", skills), null);
    assert.equal(routeSkill("build me a boarding pass app", skills), null);
    assert.equal(routeSkill("add a make target for the docs", skills), null, "a bare verb never routes");
  });

  it("ignores Muse's own skills and prompts that name nothing", () => {
    assert.equal(routeSkill("rebuild the docker images", [skill("docker")]), null, "bundled skills load themselves");
    assert.equal(routeSkill("please help me", [folder("docker", "Build containers")]), null, "stopwords only");
    assert.equal(routeSkill("go ahead", [folder("docker", "Build containers fast")]), null, "names nothing");
    assert.equal(routeSkill("yes do it", [folder("docker", "Build containers fast")]), null, "names nothing");
  });

  it("matches names across case and punctuation, never inside words", () => {
    const skills = [folder("docker compose", "Compose files"), folder("interview-me", "Ask me questions"), folder("out", "Outputs")];
    assert.equal(routeSkill("DOCKER COMPOSE up", skills)?.id, "folder:docker compose");
    assert.equal(routeSkill("undockering the ship", skills), null, "a name inside another word is not named");
    assert.equal(routeSkill("go out now", skills), null, "a stopword-only name never routes");
    assert.equal(routeSkill("interview me for the role", skills)?.id, "folder:interview-me");
    assert.equal(routeSkill("the interview went well", skills), null, "one word of two is not the name");
    assert.equal(routeSkill("fix the footer now", [folder("footer", "Footers"), folder("fix footer", "Footer fixes")])?.id, "folder:footer");
  });
});

describe("saved Ultra effort", () => {
  it("carries on as Max, now that Ultra is out of the picker", async () => {
    const { defaultPrefs, revivePrefs } = await import("../src/model/store.js");
    assert.equal(revivePrefs({ effort: "ultra" }, defaultPrefs()).effort, "max");
    assert.equal(revivePrefs({ effort: "xhigh" }, defaultPrefs()).effort, "xhigh");
  });
});

describe("skillListBlock", () => {
  const present = (name: string, blurb: string, scope: SkillEntry["scope"] = "folder"): SkillEntry => ({
    id: `${scope}:${name}`,
    name,
    displayName: name,
    description: blurb,
    shortDescription: blurb,
    scope,
    activation: "user-invocable-only",
  });

  it("lists folder skills with their blurbs, alphabetically", () => {
    const block = skillListBlock([present("zebra", "Stripes."), present("apple", "Fruit.")], 2);
    assert.match(block, /^<available_skills>\n/);
    assert.match(block, /- apple: Fruit\./);
    const apple = block.indexOf("- apple:");
    const zebra = block.indexOf("- zebra:");
    assert.ok(apple >= 0 && zebra > apple, "alphabetical so diffs stay stable");
    assert.match(block, /invoke it by name/);
    assert.match(block, /<\/available_skills>$/);
  });

  it("caps long libraries and says how many more exist", () => {
    assert.ok(SKILL_LIST_LIMIT > 0);
    const many = Array.from({ length: SKILL_LIST_LIMIT + 5 }, (_, i) => present(`s${String(i).padStart(2, "0")}`, "B."));
    const block = skillListBlock(many, SKILL_LIST_LIMIT + 5);
    assert.match(block, /\(\+5 more in the library\)/);
    assert.ok(!block.includes("- s25:"), "beyond the cap stays out");
  });

  it("stays empty without folder skills", () => {
    assert.equal(skillListBlock([], 0), "");
    assert.equal(skillListBlock([present("cli", "B.", "user")], 1), "");
  });

  it("lists remote skills alongside folder skills", () => {
    const block = skillListBlock([present("fed", "From a feed.", "remote")], 1);
    assert.match(block, /- fed: From a feed\./);
  });
});

describe("skillListDelta", () => {
  const entry = (id: string, name: string, blurb: string) => ({ id, name, blurb });

  it("stays silent when nothing changed", () => {
    const before = [entry("folder:a", "a", "A.")];
    assert.equal(skillListDelta(before, 1, [entry("folder:a", "a", "A.")], 1), "");
  });

  it("reports added, removed and rewritten blurbs", () => {
    const delta = skillListDelta(
      [entry("folder:a", "a", "A."), entry("folder:gone", "gone", "G.")],
      2,
      [entry("folder:a", "a", "A, rewritten."), entry("folder:b", "b", "B.")],
      2,
    );
    assert.match(delta, /^<available_skills_update>\n/);
    assert.match(delta, /\+ b: B\./);
    assert.match(delta, /- gone/);
    assert.match(delta, /~ a: A, rewritten\./);
  });

  it("notes a changed library size on its own", () => {
    const delta = skillListDelta([entry("folder:a", "a", "A.")], 1, [entry("folder:a", "a", "A.")], 4);
    assert.match(delta, /\(\+3 more in the library\)/);
  });
});
