import manifest from "../../../app/release-manifest.json";

export const productVersion = manifest.product.version;
const displayVersion = productVersion.replace(/^(\d+\.\d+)\.0$/, "$1");
export const productEdition = manifest.release.channel === "beta" && !manifest.release.public
  ? `V${displayVersion} BETA（内部测试版）`
  : `V${productVersion}`;
export const productName = `${manifest.product.name} / ${manifest.product.english_name}`;
