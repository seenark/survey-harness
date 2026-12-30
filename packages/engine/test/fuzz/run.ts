// `bun run fuzz [--minutes N] [--seed N] [--path P] [bun test options]`
// Each package's script passes its test directory first and runs from the package.
const env: Record<string, string | undefined> = {
  ...process.env,
  FUZZ_MINUTES: "10",
  FUZZ_SEED: String(Math.floor(Math.random() * 2 ** 31)),
};
const names: Record<string, string> = {
  "--minutes": "FUZZ_MINUTES",
  "--seed": "FUZZ_SEED",
  "--path": "FUZZ_PATH",
};

const [dir, ...args] = process.argv.slice(2);
if (dir === undefined) throw new Error("run.ts needs a test directory");
const rest: string[] = [];
for (let i = 0; i < args.length; i++) {
  const arg = args[i]!;
  const name = names[arg];
  if (name === undefined) {
    rest.push(arg);
    continue;
  }
  const value = args[++i];
  if (value === undefined) throw new Error(`${arg} needs a value`);
  env[name] = value;
}
if (!(Number(env.FUZZ_MINUTES) > 0)) throw new Error("--minutes must be a number above 0");
if (!Number.isInteger(Number(env.FUZZ_SEED))) throw new Error("--seed must be a whole number");

console.log(`fuzz: seed ${env.FUZZ_SEED}, ${env.FUZZ_MINUTES} minute(s)`);
const { exitCode } = Bun.spawnSync([process.execPath, "test", dir, ...rest], {
  env,
  stdio: ["inherit", "inherit", "inherit"],
});
process.exit(exitCode);
