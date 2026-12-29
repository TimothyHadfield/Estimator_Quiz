# Daily question changes, applied 2026-12-29

Tim approved rewording 5 upcoming questions and replacing about 12 weak ones. Only future dailies changed. Pre-change copy: `backups/questions-2026-12-28/` (local, gitignored), with the exact update in `update-applied.json`.

Read-back after the write: 2,347 questions, 94 days checked (2026-12-28 to 2027-03-31), every day has 5 existing questions with unique keys, and no path changed that wasn't in the update.

## Reworded
| Date | Key | Old text (answer) | New text (answer) | Source |
|---|---|---|---|---|
| 2027-01-10 | 3766 | How many e-bikes were registered in China in 2025? (380,000,000) | About how many e-bikes and other electric two-wheelers were in use in China in 2025? (same) | https://www.chinadaily.com.cn/a/202509/17/WS68ca5817a3108622abca147c.html |
| 2027-01-12 | 2855 | How many plastic drink bottles were sold around the world in 2017? (480 billion) | ...in 2016? (same) | https://gulfnews.com/uae/environment/a-million-plastic-bottles-a-minute-1.2053535 |
| 2027-01-12 | 4675 | In the Great Mississippi Flood of 1927 ... About how many people were forced out of their homes? (637,000) | ... About how many people lost or had to leave their homes? (700,000) | https://www.ebsco.com/research-starters/history/great-mississippi-flood-1927 |
| 2027-01-22 | 3364 | How many new Christmas movies did Hallmark's two TV channels premiere in 2017? (33) | For the 2017 holiday season, how many new Christmas movies did Hallmark plan to make for its two TV channels? (same) | unchanged (CBS) |

The fifth, 4797 (WWI Gillette razors), was replaced instead; see below.

## Replaced
| Date | Old question (key, answer) | New question (key, answer) | Source |
|---|---|---|---|
| 2027-01-07 | Donner Party size (4253, 87) | In 2018 volunteers spent 11 days counting the squirrels in Central Park, the 843-acre park in the middle of New York City. About how many squirrels live there? (5160, 2,373) | https://www.nationalgeographic.com/animals/article/squirrel-census-new-york-city-central-park |
| 2027-01-14 | Maine lobster trap tags, 2012 (4164, 3,300,000) | About how many coin laundries (laundromats) are there in the US? (5161, 29,500) | https://laundryassociation.org/for-investors/industry-overview/ |
| 2027-01-16 | WWI Gillette razors (4797, 3,500,000) | People leave phones, bags, umbrellas and more on London's subway trains and buses. About how many lost items reached the lost property office each week in 2023? (5162, 6,000) | https://www.itv.com/news/london/2023-11-24/thousands-of-items-left-unclaimed-in-tfls-west-ham-lost-property-office |
| 2027-01-18 | Length of the Titanic (2840, 883) | In 2019, about how many people in the US had moved to a different house or apartment within the past year? The country had about 328 million people. (5163, 44,300,000) | https://www.census.gov/library/publications/2023/acs/acs-53.html |
| 2027-01-28 | Different words in The Cat in the Hat (3061, 236) | Many people picked up a guitar during the pandemic. By a survey for the guitar maker Fender, how many Americans aged 13 to 64 started learning in the two years up to mid-2021? (5164, 16,000,000) | https://www.guitarworld.com/news/fenders-new-guitar-player-landscape-analysis |
| 2027-01-28 | Service members in military bands, 2016 (4598, 6,656) | How many potholes did New York City's road crews fix in the year from July 2025 through June 2026? (5165, 229,365) | https://www.nyc.gov/assets/operations/downloads/pdf/mmr2026/dot.pdf |
| 2027-02-02 | Marathons to go around the Earth (5003, 950) | In 2014, about how many trampoline injuries were treated in US hospital emergency rooms? (5166, 104,691) | https://cpsc.gov/s3fs-public/085%20Trampoline%20Safety.pdf |
| 2027-02-07 | Federal gas tax in cents (4973, 18.4) | About how many times were US Postal Service workers attacked by dogs in 2025? (5167, 5,200) | https://news.usps.com/2026/06/03/usps-reports-more-than-5200-dog-attacks-in-2025/ |
| 2027-02-16 | Boston Tea Party chests (3797, 342) | In 2015, about how many grandparents in the US shared a home with a grandchild under 18? (5168, 7,300,000) | https://www.census.gov/newsroom/facts-for-features/2017/grandparents-day.html |
| 2027-02-16 | Deep fryer temperature (3536, 350) | About how many Americans usually rode a bike to work in the years 2008 to 2012? (5169, 786,000) | https://www.census.gov/newsroom/archives/2014-pr/cb14-86.html |
| 2027-02-16 | Bolshoi dancers (4904, 220) | About how many people in the US went hiking at least once in 2024? (5170, 63,000,000) | https://www.backpacker.com/news-and-events/news/outdoor-recreation-hit-an-all-time-high-in-2024-report-finds/ |
| 2027-02-18 | Gypsum in a new house (4927, 16,100) | Pickleball is a game like tennis played on a small court with a paddle and a plastic ball. How many people in the US played it in 2025? (5171, 24,300,000) | https://www.sfia.org/u-s-pickleball-participation |

Why these 12: plain recall, too niche, simple arithmetic, or nothing to reason from.

## Unscheduled spares
4253, 4164, 4797, 2840, 3061, 4598, 5003, 4973, 3797, 3536, 4904 and 4927 still exist with `pool: "daily"` but are on no scheduled date (the schedule runs to 2027-10-10). Changing the pool would have moved them into practice. The operator Swap button or `make-daily-schedule.mjs` could pick them again.

The multipliers on the new questions come from estimated guess ranges, not from real plays.
