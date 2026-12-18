import type { MilletType } from "@/types/auth";

export interface AgriImageAsset {
  src: string;
  alt: string;
}

export const MILLET_VARIETY_IMAGES: Record<MilletType, AgriImageAsset> = {
  RAGI: {
    src: "/images/millet-ragi.jpg",
    alt: "Macro photograph of reddish-brown Ragi (Finger Millet) grains with seed heads on natural burlap",
  },
  JOWAR: {
    src: "/images/millet-jowar.jpg",
    alt: "Creamy white Jowar (Sorghum) grains in a woven basket beside sorghum panicles",
  },
  BAJRA: {
    src: "/images/millet-bajra.jpg",
    alt: "Slate-olive Bajra (Pearl Millet) grains in an earthen bowl alongside pearl millet ear heads",
  },
  FOXTAIL: {
    src: "/images/millet-foxtail.jpg",
    alt: "Golden dehusked Foxtail Millet (Kangni) grains with bristled foxtail stalks",
  },
  LITTLE: {
    src: "/images/millet-little.jpg",
    alt: "Pale cream Little Millet (Kutki) grains in a terracotta bowl on textured linen",
  },
  KODO: {
    src: "/images/millet-kodo.jpg",
    alt: "Warm earthy Kodo Millet grains in a wooden bowl with golden dryland stalks",
  },
};

export const PLATFORM_IMAGES = {
  heroHarvest: {
    src: "/images/hero-millet-harvest.jpg",
    alt: "Indian dryland farmers tending golden-green millet fields at golden hour",
  },
  farmersInspecting: {
    src: "/images/farmers-inspecting-crop.jpg",
    alt: "Indian farmers inspecting freshly harvested millet panicles together in sunlit field",
  },
  warehouseStorage: {
    src: "/images/grain-warehouse-storage.jpg",
    alt: "Clean Indian FPO grain storage warehouse with stacked jute millet sacks on pallets",
  },
  logisticsTransport: {
    src: "/images/agri-logistics-transport.jpg",
    alt: "Agricultural transport truck loading millet grain sacks at rural collection center",
  },
  milletProducts: {
    src: "/images/millet-food-products.jpg",
    alt: "Clean-label Indian millet flours, puffed grains, and raw harvests arranged on cream linen",
  },
} as const;
