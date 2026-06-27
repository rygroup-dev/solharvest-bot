import { refreshSolHarvestAuth, tokenExpiry } from "../src/auth.js";
import { SolHarvestClient } from "../src/solharvestClient.js";

const client = new SolHarvestClient();
const result = await refreshSolHarvestAuth(client);

console.log(JSON.stringify({
  ok: true,
  wallet: `${result.wallet.slice(0, 6)}...${result.wallet.slice(-4)}`,
  userId: result.user?.id,
  tokenExpiry: tokenExpiry(result.token)
}, null, 2));
