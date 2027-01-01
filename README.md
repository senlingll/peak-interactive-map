# PEAK Interactive Map and Item Data

This repository contains the reusable map viewer modules, route data, item catalog data, and comparison logic used by the [PEAK Game Wiki](https://peak-game.wiki/).

## Live pages

- [Today's PEAK map rotation](https://peak-game.wiki/map-rotation#today-map)
- [Interactive 3D map](https://peak-game.wiki/interactive-map/)
- [PEAK item database](https://peak-game.wiki/items/)
- [Food and item comparison](https://peak-game.wiki/item-compare/)

### Chinese pages

- [中文今日地图](https://peak-game.wiki/zh/map-rotation/#today-map)
- [中文道具数据库](https://peak-game.wiki/zh/items/)
- [中文道具对比](https://peak-game.wiki/zh/item-compare/)

## Repository scope

The public source focuses on the map viewer, route and item data formats, route validation, item comparison logic, and examples. Production 3D models, textures, and the complete game icon pack remain outside this repository. The live site serves those resources from its own asset host.

The map viewer expects the live PEAK Game Wiki map asset host at `https://maps.peak-game.wiki/`. The source can therefore be studied and adapted without copying the production asset bundle into this repository.

## Build

```powershell
npm install
npm run build
```

The build bundles the HD Three.js viewer and copies the reusable browser modules and data files into `dist/`. The online demo remains the recommended way to try the complete viewer.

## Sources and attribution

Original game assets are sourced from the official PEAK Steam version. Data cleaning, classification, coordinate labeling, route processing, item presentation, and viewer code are maintained by PEAK Game Wiki.

- Official reference [PEAK on Steam](https://store.steampowered.com/app/3527290/PEAK/)
- Project site [peak-game.wiki](https://peak-game.wiki/)
- Community item reference [PEAK Wiki item page](https://peak.wiki.gg/wiki/Items)

This is an independent fan project. It is not affiliated with or endorsed by the game developer or publisher. See [NOTICE.md](NOTICE.md) for the attribution boundaries and [LICENSE](LICENSE) for the code license.

## Contributions

Issues and pull requests are welcome for viewer bugs, schema improvements, route validation, and item data corrections. Include the source and version when reporting a data change.
