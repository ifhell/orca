import type { AcpDialect } from './acp-dialect'

// AtomCode speaks stock ACP; dialect members land here as its quirks are found on live chats.
export const ATOMCODE_ACP_DIALECT: AcpDialect = {
  // Orca's Build/Plan toggle rides the standard session modes AtomCode's session/new advertises.
  interactionModes: { default: 'build', plan: 'plan' }
}
