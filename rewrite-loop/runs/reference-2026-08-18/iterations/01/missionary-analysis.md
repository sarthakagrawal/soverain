# Missionary-podcaster analysis — iteration 01

## BLUF

I would try this if it begins with a web page, a human guide, and one unmistakable before-and-after: I paste my podcast feed, choose one sermon, and within five minutes I see a short lesson beside the exact words and timestamp it came from. I should not install anything, open a terminal, edit a configuration file, understand a release bundle, or connect two products myself.

The promise thrills me. I already have years of sermons, conversations, and study notes that people hear once and then lose in a podcast archive. Turning that work into a small guided study and a humane community could multiply its usefulness without asking me to become a software operator. But I will not let a machine teach theology, counsel vulnerable people, quote guests, or sell words in my name without my informed approval. Today I understand the product thesis, but I do not yet understand the product experience well enough to buy it.

## What I think the product is

I think I give Soverain an RSS feed, audio files, transcripts, or manuscripts. It makes transcripts, finds themes in my actual material, and proposes a structured learning program with lessons, listening assignments, reflection questions, simple knowledge checks, and discussion prompts. It keeps every important statement connected to the episode timestamp or passage that supports it. I review, correct, exclude, and approve the result.

Then Learn Haven becomes the place my audience visits. It handles accounts, payment, progress, the private discussion space, announcements, access, refunds, and moderation. I remain the person selling the program, while the service takes a fee and helps operate it.

That is my plain-language understanding. I do not understand Harkness, Writ, Renown, Sprint, digests, schemas, grounded scopes, process receipts, UTF-8 spans, or the difference between grammatical, policy, cryptographic, and host-enforced guarantees. Those may be important inside the product, but they cannot be the words I must learn in order to use it.

## What excites me

I love the idea that my archive could become a path instead of a pile. A new listener rarely knows where to begin. I can imagine saying, “If this subject matters to you, take this four-week journey,” rather than handing someone a list of forty episode links.

I am especially excited by:

- giving old sermons and study notes a second life;
- helping a listener move from passive listening to reflection and practice;
- showing the source beside a proposed lesson, so I can catch a wrong inference quickly;
- welcoming people into one quiet, purposeful discussion space instead of sending them to a noisy social network;
- serving listeners in different time zones without adding another live meeting to my week;
- keeping my voice and actual teaching at the center rather than generating a generic course that merely sounds religious;
- being able to correct a transcript once and have that correction remain attached to the source;
- learning which parts help people without receiving private learner information I have no pastoral reason to possess; and
- having payments, access, refunds, and basic moderation work without my becoming an administrator.

The phrase that reaches me is not “AI course generation.” It is “your existing work, carefully arranged into a journey that you personally authorize.”

## Everything I still do not understand

I cannot tell what I actually open. Is Soverain a website, a desktop application, a folder on my computer, or a service run for me by an operator? “Local creator studio” sounds reassuring, but the root project describes installs, commands, Linux services, and TypeScript configuration. None of that is available to me. If local processing requires a powerful computer, a large download, or leaving an application running overnight, I need to know that before I sign up.

I also cannot answer these basic questions from the draft:

- Do I have one account and one dashboard, or separate Soverain and Learn Haven accounts?
- Who moves the approved program from the creator side to the learner side? Does one Publish button do it?
- How long does a typical podcast feed take to import, and can I start with three episodes instead of surrendering my whole archive?
- What happens when an episode has a guest, a copyrighted music bed, a quoted book, or a Bible translation whose publication rights are not mine?
- Does the system know the difference between “I said this,” “my guest said this,” “I quoted this,” and “I described a view I reject”?
- What does “model egress” mean in the moment I must decide? I need to see which file will go to which company, why, how long it may be retained, and what happens if I say no.
- Is local transcription good enough for names, scripture references, Hebrew or Greek words, accented speakers, poor remote audio, and overlapping voices?
- Will uncertain words be gathered into one short correction queue, or must I proofread every minute of every episode?
- What counts as a material change that cancels my approval? Will correcting a comma force me to review an entire program again?
- Can I approve a lesson while rejecting one question inside it? Can I rewrite in ordinary text boxes?
- Can the system generate a statement that is not a quotation? If so, how does it label inference, paraphrase, and my own approved wording differently?
- What does the learner see when clicking a citation? A sentence, a transcript passage, or audio starting at the correct second?
- Is the program evergreen, cohort-based, or both? What does “scheduled discussion” require me to do each week?
- Who welcomes learners, answers login questions, handles chargebacks, and deals with spam or harassment?
- What does it mean that I am the merchant of record? Am I responsible for sales tax, receipts, refunds, disputes, privacy requests, and accounting in every place a listener lives?
- Do I need a Stripe account, and will someone sit with me while I connect it? I cannot configure Stripe Connect.
- What percentage does the platform take, what payment fees are additional, and can transcription or model costs produce a surprise bill?
- Can I offer scholarships, free seats, group access, or a free program without breaking the payment setup?
- What learner data can I see? Can I export my member list with consent? Can I permanently delete sensitive prayer requests?
- If I revoke permission for an episode, does the service show me every lesson, quotation, email, and discussion prompt affected before anything disappears?
- If I leave, can I export the approved lessons, corrected transcripts, citations, learner-facing resources, and a usable member list? Can my audience still access what they bought?
- If the company closes, who keeps the course available and how do I receive my material?
- What is the company promising to do when the machine is wrong after publication, and who is accountable for an urgent correction?
- What does the first month involve for me in hours, not technical milestones?

I do not need an architecture lesson to resolve these questions. I need a clickable tour, a sample course, a sample approval screen, a sample learner screen, a one-page rights explanation, and a price sheet.

## The exact no-CLI onboarding I expect

I expect a browser-only, assisted pilot that works like this:

1. I click **Start a guided pilot**, create an account with email, and book a 30-minute welcome call with a named person.
2. A plain web form asks for my show name, my public RSS URL, the name I publish under, my country, and what I hope listeners will learn. It does not ask me for files, keys, schemas, or hosting settings unless a human explains why.
3. I paste the same RSS link I give podcast directories. The page shows my cover art and episode titles so I know I connected the right show.
4. I select only one to three episodes and, optionally, drag in one or two sermon notes. Nothing else in my feed is used yet.
5. A rights interview walks me source by source through ordinary questions: “Did you make this?”, “Is there a guest?”, “Is there music?”, “Are you quoting a book or translation?”, “May we transcribe it?”, “May an outside AI provider process it?”, “May excerpts appear in a paid program?” Every answer has a short consequence and an **I’m not sure—ask a person** choice.
6. The page begins working and shows progress. Within five minutes I see one transcript passage and one proposed mini-lesson beside the source audio at the right timestamp. That is my first success, even if the full import takes longer.
7. I correct highlighted uncertain words in a familiar transcript editor. Names, scripture references, guest attribution, and low-confidence phrases are surfaced first.
8. I choose the audience, outcome, tone, length, and boundaries in plain language. I can say, for example, “four weeks for adults new to Christian prayer; reflective, not academic; do not provide mental-health advice; do not imply this replaces a local church.”
9. I receive a proposed outline. I approve, edit, reorder, or remove items with buttons and text boxes. I can always click a claim to hear or read its source.
10. I review each finished lesson in a split view: what my audience will see on one side and the supporting passages, inferred language, rights warnings, and changes on the other. Approval says exactly what I am authorizing.
11. I preview the whole experience as a learner on both phone and computer. I can test audio, citations, progress, discussion, emails, and a test purchase without charging a real card.
12. A human joins me for a launch check. We connect payouts through familiar hosted forms, set a price or free access, add scholarship codes, choose refund terms, and review the actual fees with an example dollar amount.
13. I invite a small private group. Only after I press **Publish this version** does the program become available. Later changes show me a simple before-and-after and ask only for the approvals affected by that change.

If any step requires a command line, software package, local server, JSON file, API key copied between screens, or a conversation with a developer, the pilot is not ready for me.

## What should be automatic and what I must review

I want the service to automatically import selected sources, preserve the originals, transcribe and align audio, identify likely speakers, find uncertain words, propose themes and sequence, attach citations, format the learner experience, track progress, send ordinary account emails, control access, calculate fees and payouts, keep backups, flag spam, and surface exceptions. I also want it to tell me when it cannot safely do one of those things. “Automatic” must never mean “silent.”

I must review the rights declaration for every source, guest, quotation, and commercial use. I must review transcript passages that support a theological claim, every lesson’s promised outcome, paraphrases and inferred claims, scripture quotations and references, exercises, knowledge checks, pastoral guidance, community prompts, pricing, refund terms, and the final learner preview. I must make the publish decision.

I want routine moderation tools to act automatically against obvious spam and abuse, but I want a human to review sanctions, contested removals, threats, self-harm language, allegations of abuse, and anything that could become a pastoral or safety matter. The service should not send an AI response that sounds like counsel from me.

## Trust, rights, and pastoral fears

My greatest fear is not an awkward sentence. It is confidently teaching something I do not believe under my name. A generated lesson might flatten a mystery, remove a qualification, turn a guest’s testimony into a rule, confuse description with endorsement, or make a pastoral observation sound like medical, legal, or spiritual direction. Exact citations help, but a citation does not make an interpretation faithful. I need visible labels for quotation, paraphrase, and machine inference, followed by my approval.

Public availability is not the same as permission for a commercial derivative work. My feed may include guests who agreed to a podcast but never agreed to a paid course. It may include a hymn, a publisher’s study material, a copyrighted Bible translation, a listener story, or a prayer request that should never be excerpted. The rights process must help me discover these problems, not merely ask me to accept liability in fine print. When the answer is uncertain, the safe result is exclusion and a conversation with a person.

I need an understandable record of what left my computer, what outside provider received it, and what stayed local. “Local-first” must not be used as a halo if the practical pilot uploads everything. I can consent to a reputable service processing selected public episodes, but I will not consent blindly, and I will not upload confidential counseling notes.

The community creates additional pastoral obligations. People may disclose grief, addiction, abuse, doubt, mental-health crises, or danger. Other people may weaponize doctrine or mistake a private group for pastoral care. I need clear community expectations, reporting and blocking, trained escalation, privacy controls, and a visible statement that the program is educational and does not replace emergency help, professional care, or a local faith community. I would begin with adults only; I am not ready to accept the safeguarding burden for minors.

I also need the right to pause a lesson or the whole program immediately, correct it, and notify affected learners without waiting for engineering support. Revoking future use is necessary, but I need help deciding what fairness requires for people who already paid.

## The audience experience I would be proud to offer

I want a learner to receive one warm invitation, create a simple account, and arrive at a calm mobile-friendly page that explains the purpose, duration, cost, privacy expectations, and what this is not. They should be able to listen in place, read an accessible transcript, open a source at the relevant moment, enlarge text, save progress, and complete a short reflection without learning a new social platform.

Each week should contain one clear lesson, one short listening or reading assignment, one practice, one optional knowledge check, and one discussion question. The discussion space should feel like a small facilitated room, not an engagement feed. No public follower counts, algorithmic outrage, advertising, or pressure to post. Learners should be able to participate quietly, report a concern, mute discussion, download the resources I permit, and request help from a person.

The page must distinguish my recorded words, a guest’s words, editorial summaries, and AI-assisted material. It should say that I approved this specific release without pretending I personally typed every sentence. It should also make scholarships and refunds dignified rather than embarrassing.

## The support I need

I need one named onboarding person who can see my pilot status, meet by video, and answer ordinary questions. I need that person to help with the feed import, rights review, transcript exceptions, first lesson, payout connection, test purchase, launch, and first refund. A library of articles is useful after someone has shown me the path; it is not onboarding.

For normal questions, a response within one business day is acceptable. For a wrong theological statement, privacy exposure, payment lockout, threat, or abuse report, I need an urgent pause button and a human response the same day. Support must own the problem across Soverain and Learn Haven rather than sending me between two teams.

I would value a monthly plain-language summary: enrollments, completion, refunds, revenue and each fee, unresolved rights warnings, moderation activity, and what requires my decision. I do not want a dashboard full of technical receipts. I want those receipts available underneath a sentence I can understand.

## Willingness to pay and price anxiety

My podcast is a ministry with a modest audience, not a venture-backed media business. I cannot justify an enterprise contract to discover whether twenty people want a study. For the smallest pilot, I would pay up to $100 once for genuine human setup and up to $39 per month while the program is live, plus a platform fee of no more than 5% of sales. Ordinary card-processing fees can be separate if they are stated clearly. I need a defined amount of transcription and generation included, with advance approval for any overage.

I might pay more later if the program earns revenue and truly saves time. I will not pay $500 before seeing a useful sample, sign an annual contract, accept a vague “configurable” fee, or discover that processor, platform, AI, storage, email, and support charges each arrive separately. If I sell twenty seats at $19, the pricing has to make sense against only $380 in gross revenue.

Being merchant of record makes me anxious because it sounds like I inherit tax, refund, fraud, privacy, and accounting obligations I do not understand. A fee is only fair if the service plainly tells me which obligations it handles, which remain mine, and where I may need professional advice. I also need to cancel without losing my sources, corrections, or approved course materials.

## Dealbreakers

I will not use the product if:

- I must install software, use a command line, edit code, or hire a technical person;
- the first visible result takes days or arrives only as files I cannot open;
- my whole archive is imported when I selected only a few sources;
- material is sent to an outside model without specific, understandable consent;
- the service claims ownership of my recordings, notes, voice, name, likeness, transcripts, corrections, or derivative program;
- my content trains a general model unless I separately and explicitly opt in;
- a lesson can publish or materially change without my approval;
- machine-written language is presented as my direct authorship;
- guest, quotation, music, translation, and privacy rights are reduced to one blanket checkbox;
- confidential notes or learner disclosures can leak into course generation;
- I cannot immediately pause harmful content or remove a person who is endangering the community;
- AI speaks as my pastor, answers crisis disclosures, or impersonates spiritual authority;
- learners are pushed into a public social network or their activity is sold for advertising;
- fees or compute costs are uncapped and unpredictable;
- I cannot export my sources, corrected transcripts, approved materials, and consenting audience data; or
- no accountable human can help when the system is wrong.

## The smallest version I would actually try this month

I would run one private, adult-only, four-week program for no more than twenty-five existing listeners. I would choose three already-public sermon episodes and two short study notes on a single subject such as practicing hope in a fearful season. I would not import my full feed, include guest episodes, add live events, accept minors, or launch a public community.

The program would have a one-page welcome, four short lessons, timestamped audio and transcript excerpts, one reflection practice and one simple check per lesson, one private discussion question per week, and a final source list. I would charge $19, provide at least five scholarship codes, and invite people directly by email. I would commit to one hour of onboarding, no more than two hours of content review, and fifteen minutes twice a week in the discussion space. The service would handle everything else with a human watching the pilot.

I would say yes this month if I can see the first cited mini-lesson within five minutes, receive the complete draft within two business days, preview the exact learner experience, understand the rights and total price, and reach a named person. Success would mean at least ten people enroll, at least five finish, the published program contains no material statement I did not knowingly approve, and I finish wanting to make a second one.

That is small enough for me to risk and real enough to teach us whether this beautiful promise can become a trustworthy ministry tool.
