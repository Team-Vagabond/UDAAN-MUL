# Mul: early warning for villages that drink from springs

UDAAN Provincial Hackathon 2026, Sudurpashchim. Challenge CD-03: climate intelligence for extreme weather.

Many hill villages in Nepal drink from a single spring, and often learn it is drying only when the water is
already low. Mul compares each spring's flow with its own usual flow for the time of year, warns villagers by
SMS when it starts to drop, and investigates the springs that fall badly.

## How it works

| Flow below the spring's usual | What happens |
|---|---|
| Less than 15% | Nothing |
| 15% to 30%, two readings in a row | SMS sent automatically |
| More than 30% | A case is opened, an AI agent investigates, a person approves |

## Features

- **Map**: every spring in Darchula with its flow against usual, and the springs warned by SMS.
- **Early warning**: fixed rules, no AI, one short message.
- **Investigation**: the agent checks flow history, rainfall, terrain and satellite images, and says whether
  drought explains the fall.
- **Human approval**: a case goes no further until a person approves it.
- **Watch log**: what every check found and what was done.

## Built with

Next.js 15, React 19, TypeScript, Tailwind CSS, Supabase, Leaflet, textbee (SMS through an Android phone),
Open-Meteo (rainfall), Copernicus Sentinel-2 (imagery) and an LLM for investigations.

## Run it

```bash
npm install
cp .env.example .env.local      # fill in your keys
npm run build
npm run start                   # http://localhost:3000
```

Full setup, architecture and demo steps are in [`docs/DOCUMENTATION.md`](docs/DOCUMENTATION.md).

## What is real and what is simulated

Elevation, satellite and rainfall data are real. **Spring flow readings are simulated**, because no sensors are
installed yet. The warning SMS goes to one test phone, not to villagers.

## Background

The investigation agent grew out of an earlier prototype of ours. The flow-based early warning, automatic SMS
and demo tools were built for UDAAN.

## Data credits

[Weather data by Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0), AWS Terrain Tiles, Copernicus
Sentinel-2, Esri basemaps.
