import type { MarketCategory } from "../../schemas/market";

export interface CmcListingEntry {
  id: number;
  name: string;
  symbol: string;
  slug: string;
  rank: number | null;
  price: number | null;
  change24hPct: number | null;
  volume24h: number | null;
  volumeChange24hPct: number | null;
  marketCap: number | null;
  marketCapChange24hPct: number | null;
  fdv: number | null;
  circulatingSupply: number | null;
  totalSupply: number | null;
  maxSupply: number | null;
}

export interface CmcCoinContract {
  address: string;
  platform: string;
}

export interface CmcCoinMetadata {
  id: number | null;
  logo: string | null;
  website: string | null;
  whitepaper: string | null;
  explorers: string[];
  socials: {
    reddit?: string;
    github?: string;
    twitter?: string;
    telegram?: string;
    chat?: string[];
    messageBoard?: string;
  };
  description?: string | null;
  category?: string | null;
  tags?: string[];
  dateLaunched?: string | null;
  contracts?: CmcCoinContract[];
}

export interface CmcLiquidationSummary {
  total24hUsd: number | null;
  long24hUsd: number | null;
  short24hUsd: number | null;
  source: "coinmarketcap" | "estimated";
}

export interface ExchangeMarketRowDto {
  rank: number;
  exchange: string;
  exchangeId: string;
  pair: string;
  market: MarketCategory;
  marketType: "spot" | "perpetual" | "equity" | "benchmark";
  price: number | null;
  deviationFromIndexPct: number | null;
  depthPlus2Usd: number | null;
  depthMinus2Usd: number | null;
  volume24hUsd: number | null;
  volumeSharePct: number | null;
  liquidityScore: number | null;
  change24hPct?: number | null;
}

export type DilutionRiskLevel = "low" | "moderate" | "high" | null;

export interface AssetProfileDto {
  symbol: string;
  base: string;
  quote: string;
  name: string;
  market: MarketCategory;
  assetClass: "crypto" | "stock" | "etf" | "forex" | "index" | "commodity" | "bond";
  source: "coinmarketcap" | "coingecko" | "yahoo" | "finnhub" | "exchange_composite";
  rank: number | null;
  ucid: number | null;
  logo: string | null;
  price: number | null;
  change24hPct: number | null;
  updatedAt: string;
  spotStats: {
    marketCap: number | null;
    marketCapChange24hPct: number | null;
    volume24h: number | null;
    volumeChange24hPct: number | null;
    volToMcapPct: number | null;
    fdv: number | null;
    circulatingSupply: number | null;
    totalSupply: number | null;
    maxSupply: number | null;
    supplyPct: number | null;
    dilutionRisk: DilutionRiskLevel;
  };
  equityStats?: {
    peRatio: number | null;
    eps: number | null;
    dividendYieldPct: number | null;
    week52High: number | null;
    week52Low: number | null;
    avgVolume: number | null;
    sharesOutstanding: number | null;
    sector: string | null;
    industry: string | null;
    exchangeName: string | null;
    marketState: string | null;
  };
  derivativesStats: {
    openInterestUsd: number | null;
    oiChange24hPct: number | null;
    derivativesVolume24hUsd: number | null;
    avgFundingRatePct: number | null;
    liquidations24hTotalUsd: number | null;
    liquidations24hLongUsd: number | null;
    liquidations24hShortUsd: number | null;
    liquidationSource: "coinmarketcap" | "estimated" | null;
  };
  pricePerformance: {
    low24h: number | null;
    high24h: number | null;
    ath: number | null;
    athDate: string | null;
    athChangePct: number | null;
  };
  description?: string | null;
  category?: string | null;
  tags?: string[];
  dateLaunched?: string | null;
  contracts?: CmcCoinContract[];
  links: {
    website: string | null;
    whitepaper: string | null;
    explorers: string[];
    socials: {
      reddit?: string;
      github?: string;
      twitter?: string;
      telegram?: string;
      chat?: string[];
      messageBoard?: string;
    };
  };
  markets: ExchangeMarketRowDto[];
}
