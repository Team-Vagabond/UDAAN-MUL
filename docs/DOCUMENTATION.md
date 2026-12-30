# Mul documentation

## 1. The problem

Hill villages often depend on one spring. A spring can fall because of low rain, or because of damage to the
land above it. Nobody measures most of them, so households find out late and officers cannot tell which spring
to look at first.

## 2. Who uses it

- Households get a short SMS when their spring starts to drop.
- A municipal water and sanitation officer watches the map and approves cases.

## 3. Flow of a reading

```
reading -> compare with usual flow -> within 15%            -> nothing
                                   -> 15 to 30%, twice      -> SMS to villagers
                                   -> over 30%              -> case -> agent -> human approval
```

**Usual flow** is the average of readings from earlier years taken within three weeks of the same date. Using
earlier years only stops a current fall from lowering "usual".

Two low readings are needed before an SMS, because one low value can be a blocked sensor. The 15% and 30%
limits are our proposal and have not been tested against field records.

## 4. The investigation agent

For a serious fall the agent gathers evidence with tools:

- flow history of the spring
- about 27 years of rainfall
- an estimate of the land that drains towards the spring, from elevation data
- Sentinel-2 images of then and now, for vegetation and built-up change

It reports whether drought explains the fall and lists likely causes with evidence. It does not decide who is
warned, and nothing is dispatched without a person's approval.

The catchment outline is a surface estimate. Water underground follows rock layers, so a field survey is needed
to confirm it.

## 5. Project layout

| Path | Contents |
|---|---|
| `app/page.tsx` | Map (home page) |
| `app/signals` | Watch log |
| `app/escalated` | Cases |
| `app/api` | Server routes |
| `lib/stats.ts` | Usual flow and warning limits |
| `lib/early-warning.ts` | Automatic SMS |
| `lib/sms-gateway.ts` | textbee connection |
| `lib/agent` | Monitoring and investigation |
| `lib/geo` | Terrain, rainfall and satellite data |
| `lib/synthetic.ts` | Simulated springs and flow |
| `supabase` | Database schema |

## 6. Setup

You need Node.js, a Supabase project and the keys listed in `.env.example`.

| Setting | Used for |
|---|---|
| Supabase values | Springs, readings, cases, watch log |
| LLM values | Investigations |
| Copernicus values | Satellite comparison |
| `TEXTBEE_API_KEY`, `TEXTBEE_DEVICE_ID`, `SMS_TEST_NUMBER` | Warning SMS |
| `ADMIN_KEY` | Protects actions that change data or cost money |
| `DEMO_NO_KEY=1` | Skips the admin key on your own computer. Ignored on Vercel; do not set it on any public server |

For a **new, empty** database run these in order. `schema.sql` deletes existing tables.

```bash
node scripts/migrate.mjs schema.sql
node scripts/migrate.mjs migrate_v3.sql
node scripts/migrate.mjs migrate_v4.sql
```

Start the app, open the map and press *Set up demo network*.

Tests: `npm test`. Check that your keys work: `node scripts/check-apis.mjs`.

## 7. Demo

1. Open the map. Red springs have open cases.
2. Press *New reading at Gokuleshwar*. One low reading is recorded and nothing is sent.
3. Press it again. The SMS goes to the test phone and the spring appears under *Warned automatically*.
4. Open a case to show the agent's findings and the approval step.
5. Press *Undo* to remove the demo readings.

## 8. Limits

- Flow is simulated. There are no sensors.
- There is no register of villagers' numbers.
- Checks are started by a button or an HTTP call; no schedule is set up.
- There is no limit yet on how often a spring can be warned.

## 9. Next steps

Weekly readings from villagers, then low-power sensors at priority springs. A pilot of ten springs for a year
would test the warning limits.
