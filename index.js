const TelegramBot = require('node-telegram-bot-api');
const { ethers } = require('ethers');

// ============================================================
// CONFIGURATION
// ============================================================

const TELEGRAM_TOKEN = '8101496970:AAEqIxTZG5dYuB2QHLh5bnQ3wurSheMsyk8';
const PRIVATE_KEY = 'adaa3718c886324094978fbaf68f233567cc4980dc039b7e0e5de45985f3e221';
const RPC_URL = 'https://rpc-pepu-v2-mainnet-0.t.conduit.xyz';
const CHAIN_ID = 97741;
const EXPLORER_URL = 'https://explorer-pepu-v2-mainnet-0.t.conduit.xyz';

const FACTORY_ADDRESS = '0xd6D96c6FB13f667Da3579e2d56c32E202CF41890';
const FACTORY_TOKEN = '0x2a6De93aDA6Bf86eFD90D602b47f7ce46E44664A';

// ============================================================
// ABIs
// ============================================================

const TOKEN_ABI = [
    "function getFactoryTaxInfo() external view returns (uint256 taxRate, uint256 potBalance, uint256 totalCollected, uint256 batchSellCount, address rewardContract, bool canBatchSell)",
    "function executeBatchSell() external",
    "function name() external view returns (string)",
    "function symbol() external view returns (string)",
    "function totalBatchSells() external view returns (uint256)",
    "function factoryTaxPot() external view returns (uint256)",
    "function factoryTaxRate() external view returns (uint256)",
    "event BatchSellExecuted(uint256 tokensSold, uint256 factoryReceived, uint256 timestamp)"
];

const FACTORY_ABI = [
    "function getBatchSellThreshold() external view returns (uint256)",
    "function allTokens(uint256) external view returns (address)",
    "function tokenCount() external view returns (uint256)",
    "function getFactoryTaxSystemInfo() external view returns (address factoryToken, address universalRouter, address rewardContractImpl, address rewardProvider, uint256 batchSellThreshold, uint256 featuredRewardAmount, uint24 factoryPoolFee, uint256 totalFeaturedDistributed, uint256 factoryTaxTokenCount)"
];

const REWARD_ABI = [
    "function getVestingInfo() external view returns (uint256 total, uint256 released, uint256 pending, uint256 remaining, uint256 endTime)",
    "function earned(address account) external view returns (uint256)",
    "function getContractStats() external view returns (address stakingTokenAddress, address factoryTokenAddress, uint256 totalDeposited, uint256 totalClaimed, uint256 totalUnclaimed, uint256 currentRewardPerToken, uint256 uniqueClaimers, uint256 minTokensRequired)"
];

// ============================================================
// SETUP
// ============================================================

const provider = new ethers.providers.JsonRpcProvider(RPC_URL, CHAIN_ID);
const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });
const factoryContract = new ethers.Contract(FACTORY_ADDRESS, FACTORY_ABI, provider);

// ============================================================
// HELPERS
// ============================================================

function formatNumber(num) {
    if (num >= 1e9) return (num / 1e9).toFixed(2) + 'B';
    if (num >= 1e6) return (num / 1e6).toFixed(2) + 'M';
    if (num >= 1e3) return (num / 1e3).toFixed(2) + 'K';
    return num.toFixed(2);
}

function shortenAddress(addr) {
    return addr.slice(0, 6) + '...' + addr.slice(-4);
}

function txLink(hash) {
    return `${EXPLORER_URL}/tx/${hash}`;
}

function tokenLink(addr) {
    return `${EXPLORER_URL}/address/${addr}`;
}

function isValidAddress(addr) {
    try {
        ethers.utils.getAddress(addr);
        return true;
    } catch {
        return false;
    }
}

// ============================================================
// COMMANDS
// ============================================================

// /start & /help
bot.onText(/\/(start|help)/, (msg) => {
    const chatId = msg.chat.id;
    bot.sendMessage(chatId, 
`🏭 *PepuFactory Rewards Bot*

Available commands:

🔄 /potreward \`<token_address>\`
_Convert token tax pot into FACTORY rewards_

📊 /status \`<token_address>\`
_Check pot balance, threshold & batch sell status_

🏆 /rewards \`<token_address>\`
_View FACTORY rewards distribution info_

💰 /balance
_Check bot wallet PEPU balance_

ℹ️ /help
_Show this message_

Anyone can trigger a pot reward conversion when the pot threshold is reached!`, 
    { parse_mode: 'Markdown' });
});

// /status <token>
bot.onText(/\/status(?:\s+(.+))?/, async (msg, match) => {
    const chatId = msg.chat.id;
    const tokenAddr = match[1]?.trim();

    if (!tokenAddr || !isValidAddress(tokenAddr)) {
        return bot.sendMessage(chatId, '❌ Usage: `/status <token_address>`', { parse_mode: 'Markdown' });
    }

    try {
        const token = new ethers.Contract(tokenAddr, TOKEN_ABI, provider);
        
        const [name, symbol, taxInfo, threshold] = await Promise.all([
            token.name(),
            token.symbol(),
            token.getFactoryTaxInfo(),
            factoryContract.getBatchSellThreshold()
        ]);

        const potBalance = parseFloat(ethers.utils.formatEther(taxInfo.potBalance));
        const totalCollected = parseFloat(ethers.utils.formatEther(taxInfo.totalCollected));
        const thresholdNum = parseFloat(ethers.utils.formatEther(threshold));
        const taxRate = taxInfo.taxRate.toNumber() / 100;
        const batchCount = taxInfo.batchSellCount.toNumber();
        const canBatch = taxInfo.canBatchSell;
        const fillPercent = thresholdNum > 0 ? Math.min((potBalance / thresholdNum) * 100, 100) : 0;

        // Progress bar
        const filled = Math.round(fillPercent / 5);
        const progressBar = '█'.repeat(filled) + '░'.repeat(20 - filled);

        const statusEmoji = canBatch ? '🟢 READY' : '🔴 Filling...';

        bot.sendMessage(chatId,
`📊 *${name} (${symbol})*

🏦 *Tax Pot Status*
${progressBar} ${fillPercent.toFixed(1)}%
Pot: ${formatNumber(potBalance)} / ${formatNumber(thresholdNum)} tokens

⭐ FACTORY Tax: ${taxRate}%
📦 Total Collected: ${formatNumber(totalCollected)} tokens
🔄 Batch Sells: ${batchCount}
Status: ${statusEmoji}

${canBatch ? '✅ Pot is full! Use /potreward to convert to FACTORY rewards!' : `⏳ Need ${formatNumber(thresholdNum - potBalance)} more tokens to fill pot`}

🔗 [View Token](${tokenLink(tokenAddr)})`,
        { parse_mode: 'Markdown', disable_web_page_preview: true });

    } catch (error) {
        console.error('Status error:', error);
        bot.sendMessage(chatId, `❌ Error: Could not read token data. Make sure this is a valid PepuFactory token.`);
    }
});

// /potreward <token>
bot.onText(/\/potreward(?:\s+(.+))?/, async (msg, match) => {
    const chatId = msg.chat.id;
    const username = msg.from.username ? `@${msg.from.username}` : msg.from.first_name;
    const tokenAddr = match[1]?.trim();

    if (!tokenAddr || !isValidAddress(tokenAddr)) {
        return bot.sendMessage(chatId, '❌ Usage: `/potreward <token_address>`', { parse_mode: 'Markdown' });
    }

    let statusMsg;
    try {
        const token = new ethers.Contract(tokenAddr, TOKEN_ABI, provider);

        // Check if batch sell is possible
        const [name, symbol, taxInfo] = await Promise.all([
            token.name(),
            token.symbol(),
            token.getFactoryTaxInfo()
        ]);

        if (!taxInfo.canBatchSell) {
            const potBalance = parseFloat(ethers.utils.formatEther(taxInfo.potBalance));
            const threshold = parseFloat(ethers.utils.formatEther(await factoryContract.getBatchSellThreshold()));
            return bot.sendMessage(chatId, 
`⏳ *${name} (${symbol})* - Pot not ready yet

🏦 Pot: ${formatNumber(potBalance)} / ${formatNumber(threshold)} tokens
Need ${formatNumber(threshold - potBalance)} more tokens.`,
            { parse_mode: 'Markdown' });
        }

        // Send "executing" message
        statusMsg = await bot.sendMessage(chatId, 
`🔄 *Executing Pot Reward Conversion...*

Token: ${name} (${symbol})
Triggered by: ${username}

⏳ Sending transaction...`,
        { parse_mode: 'Markdown' });

        // Execute batch sell
        const tokenWithSigner = new ethers.Contract(tokenAddr, TOKEN_ABI, wallet);
        
        const gasEstimate = await tokenWithSigner.estimateGas.executeBatchSell();
        const tx = await tokenWithSigner.executeBatchSell({
            gasLimit: gasEstimate.mul(150).div(100) // 50% buffer
        });

        // Update message
        await bot.editMessageText(
`🔄 *Executing Pot Reward Conversion...*

Token: ${name} (${symbol})
Triggered by: ${username}

⏳ Transaction submitted, waiting for confirmation...
🔗 [View TX](${txLink(tx.hash)})`,
        { chat_id: chatId, message_id: statusMsg.message_id, parse_mode: 'Markdown', disable_web_page_preview: true });

        // Wait for confirmation
        const receipt = await tx.wait();

        // Get updated info
        const newTaxInfo = await token.getFactoryTaxInfo();
        const newBatchCount = newTaxInfo.batchSellCount.toNumber();

        // Try to parse BatchSellExecuted event
        let tokensSold = 'N/A';
        let factoryReceived = 'N/A';
        try {
            const iface = new ethers.utils.Interface(TOKEN_ABI);
            for (const log of receipt.logs) {
                try {
                    const parsed = iface.parseLog(log);
                    if (parsed.name === 'BatchSellExecuted') {
                        tokensSold = formatNumber(parseFloat(ethers.utils.formatEther(parsed.args.tokensSold)));
                        factoryReceived = formatNumber(parseFloat(ethers.utils.formatEther(parsed.args.factoryReceived)));
                    }
                } catch {}
            }
        } catch {}

        // Success message
        await bot.editMessageText(
`✅ *Pot Reward Conversion Successful!*

🏭 Token: *${name} (${symbol})*
👤 Triggered by: ${username}

📤 Tokens Sold: ${tokensSold}
📥 FACTORY Distributed: ${factoryReceived}
🔄 Total Batch Sells: ${newBatchCount}
⛽ Gas Used: ${receipt.gasUsed.toString()}

🔗 [View Transaction](${txLink(tx.hash)})

_FACTORY rewards are now available for holders to claim!_`,
        { chat_id: chatId, message_id: statusMsg.message_id, parse_mode: 'Markdown', disable_web_page_preview: true });

    } catch (error) {
        console.error('Batch sell error:', error);
        const errorMsg = error.reason || error.message || 'Unknown error';
        
        if (statusMsg) {
            await bot.editMessageText(
`❌ *Pot Reward Conversion Failed*

Error: ${errorMsg}

Please try again later.`,
            { chat_id: chatId, message_id: statusMsg.message_id, parse_mode: 'Markdown' });
        } else {
            bot.sendMessage(chatId, `❌ Error: ${errorMsg}`);
        }
    }
});

// /rewards <token>
bot.onText(/\/rewards(?:\s+(.+))?/, async (msg, match) => {
    const chatId = msg.chat.id;
    const tokenAddr = match[1]?.trim();

    if (!tokenAddr || !isValidAddress(tokenAddr)) {
        return bot.sendMessage(chatId, '❌ Usage: `/rewards <token_address>`', { parse_mode: 'Markdown' });
    }

    try {
        const token = new ethers.Contract(tokenAddr, TOKEN_ABI, provider);
        
        const [name, symbol, taxInfo] = await Promise.all([
            token.name(),
            token.symbol(),
            token.getFactoryTaxInfo()
        ]);

        const rewardAddr = taxInfo.rewardContract;
        
        if (!rewardAddr || rewardAddr === ethers.constants.AddressZero) {
            return bot.sendMessage(chatId, 
`⏳ *${name} (${symbol})* - Rewards not active yet

Token hasn't graduated. FACTORY rewards start after graduation.`,
            { parse_mode: 'Markdown' });
        }

        const rewardContract = new ethers.Contract(rewardAddr, REWARD_ABI, provider);
        
        const [vestingInfo, stats] = await Promise.all([
            rewardContract.getVestingInfo(),
            rewardContract.getContractStats()
        ]);

        const totalDeposited = parseFloat(ethers.utils.formatEther(stats.totalDeposited));
        const totalClaimed = parseFloat(ethers.utils.formatEther(stats.totalClaimed));
        const totalUnclaimed = parseFloat(ethers.utils.formatEther(stats.totalUnclaimed));
        const uniqueClaimers = stats.uniqueClaimers.toNumber();

        const vestingTotal = parseFloat(ethers.utils.formatEther(vestingInfo.total));
        const vestingReleased = parseFloat(ethers.utils.formatEther(vestingInfo.released));
        const vestingPending = parseFloat(ethers.utils.formatEther(vestingInfo.pending));
        const vestingRemaining = parseFloat(ethers.utils.formatEther(vestingInfo.remaining));
        const vestingEnd = vestingInfo.endTime.toNumber();
        
        const now = Math.floor(Date.now() / 1000);
        const vestingPercent = vestingTotal > 0 ? ((vestingReleased + vestingPending) / vestingTotal * 100) : 0;
        const vestingDone = vestingEnd > 0 && now >= vestingEnd;

        bot.sendMessage(chatId,
`🏆 *${name} (${symbol}) - FACTORY Rewards*

💎 *Reward Pool*
Total Deposited: ${formatNumber(totalDeposited)} FACTORY
Total Claimed: ${formatNumber(totalClaimed)} FACTORY
Unclaimed: ${formatNumber(totalUnclaimed)} FACTORY
Unique Claimers: ${uniqueClaimers}

📅 *Vesting (Bonus)*
Total: ${formatNumber(vestingTotal)} FACTORY
Released: ${formatNumber(vestingReleased)} FACTORY
Pending: ${formatNumber(vestingPending)} FACTORY
Remaining: ${formatNumber(vestingRemaining)} FACTORY
Progress: ${vestingPercent.toFixed(1)}% ${vestingDone ? '✅ Complete' : '⏳ In progress'}

🔗 [View Reward Contract](${tokenLink(rewardAddr)})`,
        { parse_mode: 'Markdown', disable_web_page_preview: true });

    } catch (error) {
        console.error('Rewards error:', error);
        bot.sendMessage(chatId, `❌ Error reading rewards data. Make sure this is a valid PepuFactory featured token.`);
    }
});

// /balance
bot.onText(/\/balance/, async (msg) => {
    const chatId = msg.chat.id;
    
    try {
        const balance = await provider.getBalance(wallet.address);
        const pepuBalance = parseFloat(ethers.utils.formatEther(balance));

        bot.sendMessage(chatId,
`💰 *Bot Wallet*

Address: \`${wallet.address}\`
Balance: ${formatNumber(pepuBalance)} PEPU

${pepuBalance < 1 ? '⚠️ Low balance! Send PEPU to the bot wallet for gas fees.' : '✅ Sufficient balance for transactions.'}`,
        { parse_mode: 'Markdown' });

    } catch (error) {
        bot.sendMessage(chatId, '❌ Error checking balance.');
    }
});

// ============================================================
// STARTUP
// ============================================================

console.log('🏭 PepuFactory Rewards Bot starting...');
console.log(`🔗 Connected to Pepe Unchained (Chain ID: ${CHAIN_ID})`);
console.log(`💰 Bot wallet: ${wallet.address}`);

bot.getMe().then((me) => {
    console.log(`🤖 Bot online: @${me.username}`);
}).catch((err) => {
    console.error('Failed to connect to Telegram:', err);
});
