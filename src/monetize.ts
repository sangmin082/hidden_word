// Ads (AdMob) and the "remove ads" purchase. Everything here is a no-op in a browser.
import { Capacitor } from "@capacitor/core";
import { AdMob, AdmobConsentStatus, BannerAdPluginEvents, BannerAdPosition, BannerAdSize, RewardAdPluginEvents } from "@capacitor-community/admob";
import { NativePurchases, PURCHASE_TYPE } from "@capgo/native-purchases";
import { useSyncExternalStore } from "react";
import { readStored, writeStored } from "./ui";

/**
 * Google's public test IDs: they always serve test ads and earn nothing.
 * Replace them with the app's own AdMob IDs before release, together with
 * GADApplicationIdentifier in ios/App/App/Info.plist.
 */
const AD_UNITS = {
  banner: "ca-app-pub-3940256099942544/2435281174",
  interstitial: "ca-app-pub-3940256099942544/4411468910",
  rewarded: "ca-app-pub-3940256099942544/1712485313",
};
export const REMOVE_ADS_ID = "com.veilword.game.removeads";
const REMOVED_KEY = "veilword-ads-removed";
/** Seconds between full-screen ads, and before the first one. */
const INTERSTITIAL_GAP = 150;

const native = Capacitor.isNativePlatform();
let removed = readStored(REMOVED_KEY) === "1";
let ready = false;
let lastInterstitial = Date.now();
const listeners = new Set<() => void>();

function setRemoved(value: boolean) {
  if (removed === value) return;
  removed = value;
  writeStored(REMOVED_KEY, value ? "1" : "");
  if (value) hideBanner();
  else showBanner();
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
/** True when ads are shown at all: a native build where "remove ads" has not been bought. */
export const useAds = () => useSyncExternalStore(subscribe, () => native && !removed);
/** True where purchases exist (native builds). */
export const canPurchase = native;

const setBannerHeight = (px: number) => document.documentElement.style.setProperty("--banner", `${px}px`);

async function showBanner() {
  if (!native || removed || !ready) return;
  try {
    await AdMob.showBanner({ adId: AD_UNITS.banner, adSize: BannerAdSize.ADAPTIVE_BANNER, position: BannerAdPosition.BOTTOM_CENTER, margin: 0 });
  } catch {
    setBannerHeight(0);
  }
}
async function hideBanner() {
  setBannerHeight(0);
  if (!native) return;
  try {
    await AdMob.removeBanner();
  } catch {
    // nothing to remove
  }
}

/** Starts purchases and ads once, at launch. Asks for consent where the law requires it. */
export async function startMonetization() {
  if (!native) return;
  await refreshPurchases().catch(() => {});
  try {
    const consent = await AdMob.requestConsentInfo();
    if (consent.isConsentFormAvailable && consent.status === AdmobConsentStatus.REQUIRED) await AdMob.showConsentForm();
    const { status } = await AdMob.trackingAuthorizationStatus();
    if (status === "notDetermined") await AdMob.requestTrackingAuthorization();
  } catch {
    // ads still work without personalisation
  }
  try {
    await AdMob.initialize();
    await AdMob.addListener(BannerAdPluginEvents.SizeChanged, (size) => setBannerHeight(removed ? 0 : size.height));
    await AdMob.addListener(BannerAdPluginEvents.FailedToLoad, () => setBannerHeight(0));
    ready = true;
    await showBanner();
  } catch {
    // no ads this session
  }
}

/** Shows a full-screen ad at a natural break, at most once every INTERSTITIAL_GAP seconds. */
export async function maybeInterstitial() {
  if (!native || removed || !ready || Date.now() - lastInterstitial < INTERSTITIAL_GAP * 1000) return;
  lastInterstitial = Date.now();
  try {
    await AdMob.prepareInterstitial({ adId: AD_UNITS.interstitial });
    await AdMob.showInterstitial();
  } catch {
    // no ad available
  }
}

/**
 * Shows a rewarded ad. Resolves true when the reward should be given: the ad was watched,
 * ads are removed, or no ad could be loaded (the player is not punished for that).
 */
export async function rewarded(): Promise<boolean> {
  if (!native || removed || !ready) return true;
  let earned = false;
  const handle = await AdMob.addListener(RewardAdPluginEvents.Rewarded, () => {
    earned = true;
  });
  try {
    await AdMob.prepareRewardVideoAd({ adId: AD_UNITS.rewarded });
  } catch {
    await handle.remove();
    return true;
  }
  try {
    const item = await AdMob.showRewardVideoAd();
    return earned || !!item;
  } catch {
    return earned;
  } finally {
    await handle.remove();
  }
}

async function refreshPurchases() {
  const { purchases } = await NativePurchases.getPurchases({ productType: PURCHASE_TYPE.INAPP, onlyCurrentEntitlements: true });
  setRemoved(purchases.some((p) => p.productIdentifier === REMOVE_ADS_ID && !p.revocationDate));
}
/** The localised price of "remove ads", or null when the store cannot be reached. */
export async function removeAdsPrice(): Promise<string | null> {
  if (!native) return null;
  try {
    const { product } = await NativePurchases.getProduct({ productIdentifier: REMOVE_ADS_ID, productType: PURCHASE_TYPE.INAPP });
    return product?.priceString ?? null;
  } catch {
    return null;
  }
}
/** Buys "remove ads". Resolves true when ads are now removed. */
export async function buyRemoveAds(): Promise<boolean> {
  try {
    await NativePurchases.purchaseProduct({ productIdentifier: REMOVE_ADS_ID, productType: PURCHASE_TYPE.INAPP, quantity: 1 });
    setRemoved(true);
  } catch {
    // cancelled or failed
  }
  return removed;
}
/** Restores an earlier purchase. Resolves true when ads are now removed. */
export async function restorePurchases(): Promise<boolean> {
  try {
    await NativePurchases.restorePurchases();
    await refreshPurchases();
  } catch {
    // store unreachable
  }
  return removed;
}
