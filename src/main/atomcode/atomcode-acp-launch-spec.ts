import { join } from 'node:path'
import type { AcpLaunchSpec } from '../acp/launch/acp-launch-contract'
import { ATOMCODE_ACP_DIALECT } from '../acp/acp-dialects/atomcode-dialect'
import { directoryAccountBinding } from '../acp/launch/acp-account-binding'
import { deliverAtomCodeInstructions } from '../acp/launch/acp-instructions'
import { agentSessionSetupFor } from '../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import {
  resumeInvocationFromOptions,
  type StructuredAgentSessionHistory
} from '../native-chat/conversation-adoption/structured-agent-cli-conversations'

// Chats and terminals share ATOMCODE_HOME's session store; Session History does not list AtomCode
// rows yet. `--resume <id>` reopens one and bare `-c` the last.
const ATOMCODE_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: [],
  rowSessionId: (link) => link.handle.nativeId,
  parseResumeArgs: (args) =>
    resumeInvocationFromOptions(args, {
      targetless: ['-c', '--continue'],
      markers: ['--resume']
    })
}

export const ATOMCODE_LAUNCH_SPEC: AcpLaunchSpec = {
  agent: 'atomcode',
  command: 'atomcode',
  // The bypass flag is root-only (the ACP subcommand takes none), so it precedes `acp`.
  args: ({ fullAccess }) => (fullAccess ? ['--dangerously-skip-permissions', 'acp'] : ['acp']),
  env: {},
  dialect: ATOMCODE_ACP_DIALECT,
  loginCommand: agentSessionSetupFor('atomcode')?.loginCommand ?? [],
  account: directoryAccountBinding('ATOMCODE_HOME', (homePath) => join(homePath, '.atomcode')),
  // The npm distribution puts the binary on PATH; no install-script folder to search.
  installDirectories: () => [],
  // The release line this integration was verified against.
  minimumVersions: ['5.2.9'],
  // A throwaway session lists the configured providers' models, including the configured default,
  // and sessionCapabilities.delete clears it (verified live on 5.2.9).
  modelDiscovery: { kind: 'session', listingNamesConfiguredModel: true },
  instructions: deliverAtomCodeInstructions,
  instructionsInWorkspace: true,
  // AtomCode reports /compact among its available commands.
  compaction: true,
  transcriptImport: null,
  sessionHistory: ATOMCODE_SESSION_HISTORY
}
