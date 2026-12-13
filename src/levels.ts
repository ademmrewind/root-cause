/*
 * Missions. Answers are stored only as SHA-256 hashes of the normalised
 * answer, so reading the source does not spoil the game (the tests do contain
 * the walkthrough, so stay out of tests/ if you want to play fair).
 */

export type Level = {
  id: number;
  title: string;
  question: string;
  /** Shown once, before the question. */
  story: string;
  cwd: string;
  hints: string[];
  answerHash: string;
  /** Shown after a correct answer: what this teaches about real incidents. */
  debrief: string;
};

export const LEVELS: Level[] = [
  {
    id: 1,
    title: "First shift",
    story: "It is 09:15. Your phone buzzes: P1 incident, shop-01. You open a terminal.",
    question: "What is the number of the incident ticket? (for example INC-0000)",
    cwd: "/home/analyst",
    hints: [
      "Use `ls` to see what is in your home directory.",
      "There is a ticket file. `cat` prints a file; the number is on its first line.",
      "cat ticket.txt",
    ],
    answerHash: "084be3718c5558c32bd809c080efa78df21c2e13a863c8eb12680ae2de055b8b",
    debrief: "Every investigation starts with the ticket: it tells you what was observed, when, and where the evidence is.",
  },
  {
    id: 2,
    title: "The loudest client",
    story: "The web server log has over two thousand lines. Before reading them one by one, get a feel for who is talking to the server.",
    question: "Which IP address sent the most requests to the web server?",
    cwd: "/var/log/nginx",
    hints: [
      "The client IP is the first field of every line in access.log.",
      "`cut -d ' ' -f 1 access.log` prints only the IPs. Count identical lines with `sort | uniq -c`.",
      "cut -d ' ' -f 1 access.log | sort | uniq -c | sort -nr | head",
    ],
    answerHash: "0c25434b09c62046f88142b1412b949ea7e9bc61479d71b2b74ab8dbc3d2d946",
    debrief:
      "That address is a search-engine crawler (look at its user agent with grep). The loudest client is rarely the attacker: real intrusions are usually quiet. Counting is still the right first step, because it tells you what normal looks like.",
  },
  {
    id: 3,
    title: "Way in",
    story: "Web traffic looks normal at first sight. Next stop: who logged in to the server over SSH?",
    question: "Someone guessed a password over SSH and got in. Which account did they log into?",
    cwd: "/var/log",
    hints: [
      "Successful SSH logins contain the word `Accepted` in auth.log.",
      "`grep Accepted auth.log` shows every login. Two of the addresses are from the office network (10.0.0.x).",
      "Compare with failures: grep 'Failed password' auth.log | cut -d ' ' -f 9,11 | sort | uniq -c",
    ],
    answerHash: "54d00d867758cef816bc4685f58e327b949712b07ebd17c3485f3ffc9e9f5133",
    debrief:
      "Over 200 failed passwords in 20 minutes, then a success from the same address: a textbook brute-force compromise. Alice's note in /home/alice/notes.txt explains why it worked: the backup account still had its default password.",
  },
  {
    id: 4,
    title: "Hidden in plain sight",
    story: "You have the account. Attackers almost always leave something behind in the home directory they land in.",
    question: "The attacker downloaded a script from the internet. From which domain?",
    cwd: "/home/backup",
    hints: [
      "Files starting with a dot are hidden. `ls -a` shows them. `.bash_history` shows what was typed.",
      "The history runs a file in ~/.cache. It looks like gibberish: it is base64.",
      "cat .cache/.sysupd | base64 -d",
    ],
    answerHash: "14e8341b9150e2ebb732812da9ce91cc3db58b971a32870f16b7580f3261e4cd",
    debrief:
      "Base64 is not encryption, just packaging that dodges naive keyword searches. The attacker also ran `history -c`, but the history file was already written to disk. Always check hidden files and shell histories.",
  },
  {
    id: 5,
    title: "Staying power",
    story: "A downloaded script on its own dies with a reboot. Attackers want to come back.",
    question: "The attacker made the system run a program every five minutes. What is its full path?",
    cwd: "/etc",
    hints: [
      "Scheduled jobs live in /etc/cron.d. List them with `ls cron.d`.",
      "Look for something that runs from a temporary directory. `grep -r tmp cron.d`",
      "cat cron.d/sysupdate",
    ],
    answerHash: "00d66adc03f3a19efc37db8ba9efb75b71af182e72c1ec84561479f8e44394ef",
    debrief:
      "Persistence via cron, disguised with a harmless-sounding name and a program called 'kworker', which imitates a kernel thread. Programs running from /tmp or /var/tmp, especially from hidden directories, are a classic red flag.",
  },
  {
    id: 6,
    title: "The front door",
    story: "Back to the web server. The card numbers did not come from SSH: they came through the shop itself.",
    question: "The attacker's IP also attacked the website with SQL injection. Which database table holding card data did they read?",
    cwd: "/var/log/nginx",
    hints: [
      "You know the attacker's IP from mission 3. `grep` for it in access.log.",
      "The interesting requests go to /products. URLs are encoded: %20 is a space. Pipe them through `urldecode`.",
      "grep 192.0.2.66 access.log | grep UNION | urldecode",
    ],
    answerHash: "df384ae97c77ad3001626aab01f2eb2aad176448109165df1d64c57b7091cd1c",
    debrief:
      "`UNION SELECT ... FROM payments` appended to a product id: the shop built its SQL by gluing user input into a query. The fix is parameterised queries. Notice the 500 errors before the successful injection: the attacker was probing how the query was built.",
  },
  {
    id: 7,
    title: "How much",
    story: "The injection also leaked staff password hashes. Shortly after, the attacker logged into the shop's admin panel.",
    question: "How many customer export requests did the attacker make?",
    cwd: "/var/log/nginx",
    hints: [
      "Exports go to /admin/export. Not every export request is the attacker: the owner uses it too.",
      "Filter by the attacker's IP first, then by the path. `grep -c` counts matching lines.",
      "grep 192.0.2.66 access.log | grep -c table=customers",
    ],
    answerHash: "7a61b53701befdae0eeeffaecc73f14e20b537bb0f8b91ad7c2936dc63562b25",
    debrief:
      "Each page is one slice of the customer table, so this number tells you how much was taken, and whom you have to notify. Scoping the impact is what turns 'we were hacked' into a report that legal and the bank can act on.",
  },
  {
    id: 8,
    title: "Patient zero",
    story: "Last question for the report: when did it start?",
    question: "At what time (HH:MM:SS) did the attacker send their very first request to the web server?",
    cwd: "/var/log/nginx",
    hints: [
      "The log is in time order. Filter by the attacker's IP.",
      "`head -n 1` keeps only the first line.",
      "grep 192.0.2.66 access.log | head -n 1",
    ],
    answerHash: "d574d182a84c608b7883a23c9d046dbe96e04db4a9fd641b3d1ad6e7dcedd182",
    debrief:
      "02:13:07: a request for robots.txt, which lists the paths a site does not want indexed, such as /admin/. The full story: recon at 02:13, SQL injection at 02:16, card data and staff hashes stolen, admin login at 02:19, customer export, an SSH brute force on the backup account from 02:22, a dropper script, and cron persistence. Case closed. Write it up, then rotate every credential.",
  },
];

export function normalizeAnswer(answer: string): string {
  return answer.trim().replace(/^["'`]|["'`]$/g, "").trim().toLowerCase();
}

export async function hashAnswer(answer: string): Promise<string> {
  const data = new TextEncoder().encode(normalizeAnswer(answer));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function checkAnswer(level: Level, answer: string): Promise<boolean> {
  return (await hashAnswer(answer)) === level.answerHash;
}
