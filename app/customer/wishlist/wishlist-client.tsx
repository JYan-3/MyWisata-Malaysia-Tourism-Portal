"use client";

import { useTranslation } from "react-i18next";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/providers/auth";
import { Bookmark, Compass, Search } from "lucide-react";
import type { ComputedActivity } from "@/backend/core/types";
import { ActivityCard } from "@/components/customer/activity-card";
import { DiscoverySearchField } from "@/components/customer/discovery-filters";
import { ProductCard } from "@/components/customer/product-card";
import { toDiscoveryCatalogueCard } from "@/lib/customer/product-catalogue";
import { CustomerCardGrid, CustomerPageShell, CustomerPageTitle } from "@/components/customer/customer-page-shell";
import { SavedDestinationCard } from "@/components/customer/saved-destination-card";
import { ToolbarSelect } from "@/components/shared/toolbar-select";
import { Pagination } from "@/components/shared/pagination";
import { Button } from "@/components/ui/button";
import { useSavedDestinations } from "@/components/providers/saved-destinations";
import { useWishlist } from "@/components/providers/wishlist";
import { groupAccommodationByProperty } from "@/lib/customer/discovery-ranking";
import { MALAYSIA_DESTINATIONS } from "@/lib/customer/malaysia-destinations";

type SavedDestinationRow = { state: string; savedAt: string };
type SavedTab = "all" | "places" | "hotels" | "products";

const PAGE_SIZE = 24;

function matchesSearch(fields: Array<string | null | undefined>, query: string): boolean {
  if (!query) return true;
  return fields.some((field) => field?.toLowerCase().includes(query));
}

function EmptySavedState({ tab }: { tab: SavedTab }) {
  const { t } = useTranslation("customer");
  const copy = tab === "places"
    ? { title: t("ui.wishlist.noPlaces"), description: t("ui.wishlist.savePlaces") }
    : tab === "hotels" || tab === "products"
      ? { title: t("ui.wishlist.noExperiences"), description: t("ui.wishlist.saveExperiences") }
      : { title: t("ui.wishlist.empty"), description: t("ui.wishlist.saveBoth") };

  return (
    <div className="rounded-2xl border border-border px-6 py-14 text-center">
      <Bookmark size={24} className="mx-auto text-primary" />
      <h2 className="mt-4 font-[family-name:var(--font-display)] text-xl font-bold text-foreground">{copy.title}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">{copy.description}</p>
      <Button asChild className="mt-5 h-11"><Link href="/customer"><Compass size={15} aria-hidden="true" /> {t("ui.wishlist.explore")}</Link></Button>
    </div>
  );
}

function EmptySearchState({ onClear }: { onClear: () => void }) {
  const { t } = useTranslation("customer");

  return (
    <div className="rounded-2xl border border-border px-6 py-14 text-center">
      <Search size={22} aria-hidden="true" className="mx-auto text-muted-foreground" />
      <p className="mt-3 text-sm font-medium text-foreground">{t("ui.wishlist.noSearchMatches")}</p>
      <Button type="button" variant="outline" onClick={onClear} className="mt-4 h-11">{t("ui.wishlist.clearSearch")}</Button>
    </div>
  );
}

export function SavedHubClient({ ownerId, activities, destinations, hotelRooms = [] }: { ownerId: string; activities: ComputedActivity[]; destinations: SavedDestinationRow[]; hotelRooms?: ComputedActivity[] }) {
  const { t: tCustomer } = useTranslation("customer");
  const { currentUser, loading: authLoading } = useAuth();
  const { savedStates, hydrated: placesHydrated, denied: placesDenied } = useSavedDestinations();
  const { savedIds, hydrated: productsHydrated, savedOutletIds, outletHydrated, denied, outletDenied, revision } = useWishlist();
  const router = useRouter();
  const [refreshingCards, startRefresh] = useTransition();
  const attemptedRefresh = useRef("");
  const owned = !authLoading && currentUser?.id === ownerId;
  const needsOwnerSnapshot = !authLoading && Boolean(currentUser) && !owned;
  useEffect(() => { attemptedRefresh.current = ""; }, [currentUser?.id, ownerId]);

  const [tab, setTab] = useState<SavedTab>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [requestedPage, setRequestedPage] = useState(1);

  // Server snapshots remain useful after an initial read failure, but never
  // after denial or for a different authenticated owner.
  const hotels = groupAccommodationByProperty(hotelRooms).filter((hotel) => !outletDenied && (!outletHydrated || savedOutletIds.has(hotel.outlet.id)));
  const initialStates = new Set(destinations.map((destination) => destination.state));
  const effectiveSavedStates = placesDenied ? new Set<string>() : placesHydrated ? savedStates : initialStates;
  const initialProductIds = new Set(activities.map((activity) => activity.id));
  const effectiveSavedIds = denied ? new Set<string>() : productsHydrated ? savedIds : initialProductIds;
  const savedProducts = activities.filter((activity) => effectiveSavedIds.has(activity.id));
  const destinationRows = placesHydrated
    ? [...savedStates].map((state) => ({ state, savedAt: "" }))
    : destinations;
  const savedPlaces = destinationRows
    .filter((destination) => effectiveSavedStates.has(destination.state))
    .map((record) => ({
      record,
      destination: MALAYSIA_DESTINATIONS.find((item) => item.state === record.state),
    }))
    .filter((item): item is { record: SavedDestinationRow; destination: (typeof MALAYSIA_DESTINATIONS)[number] } => Boolean(item.destination));

  const totalSaved = savedPlaces.length + hotels.length + savedProducts.length;
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const hasSearchQuery = normalizedQuery.length > 0;

  const filteredPlaces = hasSearchQuery
    ? savedPlaces.filter(({ destination }) => matchesSearch([destination.state, destination.zone, destination.attraction], normalizedQuery))
    : savedPlaces;
  const filteredHotels = hasSearchQuery
    ? hotels.filter((hotel) => matchesSearch([hotel.outlet?.name, hotel.outlet?.vendorName, hotel.outlet?.city, hotel.outlet?.state, hotel.name, hotel.category], normalizedQuery))
    : hotels;
  const filteredProducts = hasSearchQuery
    ? savedProducts.filter((activity) => matchesSearch([activity.name, activity.category, activity.outlet?.vendorName, activity.outlet?.name, activity.outlet?.city, activity.outlet?.state], normalizedQuery))
    : savedProducts;

  const tabs: Array<{ value: SavedTab; label: string; count: number }> = [
    { value: "all", label: tCustomer("ui.wishlist.allSaved"), count: filteredPlaces.length + filteredHotels.length + filteredProducts.length },
    { value: "places", label: tCustomer("ui.wishlist.placesTab"), count: filteredPlaces.length },
    { value: "hotels", label: tCustomer("ui.wishlist.hotelsTab"), count: filteredHotels.length },
    { value: "products", label: tCustomer("ui.wishlist.productsTab"), count: filteredProducts.length },
  ];
  // Places first, then hotels, then products: only places carry the day they were saved.
  const entries = [
    ...(tab === "all" || tab === "places" ? filteredPlaces.map(({ destination }) => ({ kind: "place" as const, destination })) : []),
    ...(tab === "all" || tab === "hotels" ? filteredHotels.map((hotel) => ({ kind: "hotel" as const, hotel })) : []),
    ...(tab === "all" || tab === "products" ? filteredProducts.map((activity) => ({ kind: "product" as const, activity })) : []),
  ];
  const pageCount = Math.max(1, Math.ceil(entries.length / PAGE_SIZE));
  // Removing the last card of the last page must not leave an empty page.
  const page = Math.min(requestedPage, pageCount);
  const visibleEntries = entries.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const availableOutlets = new Set(hotelRooms.map((room) => room.outlet.id));
  const missingCards = owned ? [
    ...(!denied && productsHydrated ? [...savedIds].filter((id) => !initialProductIds.has(id)).map((id) => `product:${id}`) : []),
    ...(!outletDenied && outletHydrated ? [...savedOutletIds].filter((id) => !availableOutlets.has(id)).map((id) => `outlet:${id}`) : []),
  ].sort().join("|") : "";
  useEffect(() => {
    if ((!missingCards && !needsOwnerSnapshot) || refreshingCards) return;
    const signature = needsOwnerSnapshot
      ? `owner:${currentUser?.id}:server:${ownerId}`
      : `${ownerId}:${revision}:${missingCards}`;
    if (attemptedRefresh.current === signature) return;
    let timer: number | null = null;
    const schedule = () => {
      if (timer !== null) window.clearTimeout(timer);
      if (document.visibilityState !== "visible" || attemptedRefresh.current === signature) return;
      timer = window.setTimeout(() => {
        if (document.visibilityState !== "visible") return;
        attemptedRefresh.current = signature;
        // RSC merges preserve this page's tab and scroll; never reload Profile.
        startRefresh(() => router.refresh());
      }, 250);
    };
    schedule();
    document.addEventListener("visibilitychange", schedule);
    window.addEventListener("focus", schedule);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
      window.removeEventListener("focus", schedule);
    };
  }, [currentUser?.id, missingCards, needsOwnerSnapshot, ownerId, refreshingCards, revision, router]);

  if (!owned) return null;

  return (
    <>
      <CustomerPageTitle title={tCustomer("ui.wishlist.title")} />
      <CustomerPageShell wide className="pt-0 sm:pt-0">
        {totalSaved > 0 && (
          <div className="flex flex-col gap-2 sm:flex-row">
            <DiscoverySearchField
              value={searchQuery}
              onChange={(value) => { setSearchQuery(value); setRequestedPage(1); }}
              placeholder={tCustomer("ui.wishlist.searchPlaceholder")}
              ariaLabel={tCustomer("ui.wishlist.searchAria")}
            />
            <ToolbarSelect
              label={tCustomer("ui.wishlist.savedContent")}
              value={tab}
              options={tabs.map(({ value, label, count }) => ({ value, label: `${label} (${count})` }))}
              onChange={(value) => { setTab(value); setRequestedPage(1); }}
            />
          </div>
        )}

        {entries.length === 0 ? (
          hasSearchQuery && totalSaved > 0
            ? <EmptySearchState onClear={() => setSearchQuery("")} />
            : <EmptySavedState tab={tab} />
        ) : (
          <>
            <CustomerCardGrid className="grid-cols-2 gap-x-3.5 gap-y-6 lg:grid-cols-3 lg:gap-x-6 lg:gap-y-7 xl:grid-cols-4">
              {visibleEntries.map((entry) => entry.kind === "place"
                ? <SavedDestinationCard key={`place:${entry.destination.state}`} destination={entry.destination} />
                : entry.kind === "hotel"
                  ? <ActivityCard key={`hotel:${entry.hotel.outlet.id}`} activity={entry.hotel} returnTo="/customer/saved" />
                  : <ProductCard key={`product:${entry.activity.id}`} listing={toDiscoveryCatalogueCard(entry.activity, { labels: false })} returnTo="/customer/wishlist" />)}
            </CustomerCardGrid>
            <Pagination
              ariaLabel={tCustomer("ui.wishlist.savedContent")}
              currentPage={page}
              totalPages={pageCount}
              totalItems={entries.length}
              pageSize={PAGE_SIZE}
              onPageChange={setRequestedPage}
            />
          </>
        )}
      </CustomerPageShell>
    </>
  );
}
