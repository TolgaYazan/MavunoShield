import type { NextConfig } from "next";

// Local FNN node stores, logs, SQLite files and helper scripts are never part
// of the Next.js server bundle. Excluding them also keeps the build from
// trying to read FNN's locked RocksDB files while nodes are running.
const LOCAL_RUNTIME_FILES = [
  "./infra/**/*",
  "./data/**/*",
  "./scripts/**/*",
  "./tests/**/*",
  "./*.log",
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  agentRules: false,
  outputFileTracingExcludes: {
    "**": LOCAL_RUNTIME_FILES,
    "*": LOCAL_RUNTIME_FILES,
    "/*": LOCAL_RUNTIME_FILES,
    "/**/*": LOCAL_RUNTIME_FILES,
  },
};

export default nextConfig;
