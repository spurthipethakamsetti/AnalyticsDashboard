// What the Ask box knows, in plain words. Kept in sync with semantic/schema.json by a test.
export const HELP_TOPICS = [
  { label: 'Numbers', text: 'views, watch time (minutes or hours), unique viewers, ad impressions, ad revenue' },
  { label: 'What was watched', text: 'title, series, media type (Movie, Episode, Clip), Live or on-demand' },
  { label: 'Who and where', text: 'country (US, UK, Canada, India), platform (Mobile, Smart TV, Desktop, Tablet), operating system, plan (Ad-supported or Subscription)' },
  { label: 'When', text: 'any date. “Last 7 days”, “last week” and “yesterday” count back from the last day of data.' },
];

export const HELP_GROUPS = [
  {
    title: 'Totals and rankings',
    questions: ['How many views did we get in total?', 'What are the top 10 titles by watch time?', 'Which series has the most unique viewers?', 'Which country earns the most ad revenue?'],
  },
  {
    title: 'Comparisons',
    questions: ['Compare views on Mobile versus Smart TV.', 'Which platform has the longest average watch time?', 'Do ad-supported viewers watch more than subscribers?', 'Which media type earns the most revenue per view?'],
  },
  {
    title: 'Trends over time',
    questions: ['Daily views for the last 14 days.', 'Monthly ad revenue this year.', 'Which day of the week has the most views?'],
  },
  {
    title: 'Ads and money',
    questions: ['What is the ad revenue per 1000 impressions by country?', 'How much revenue came from Smart TVs in the US?', 'Which 5 titles earn the most ad revenue?'],
  },
];

export const HELP_LIMITS = [
  'Only this dataset: no weather, news or general knowledge.',
  'Things it does not record, such as age, gender, names or prices.',
  'Read-only: requests to change or delete data are blocked.',
];
