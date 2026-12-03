# Hobbes Ideation - to be transposed into 00-goal.md

## Initial Projects

There are 4 initial projects that the Hobbes system is going to be based on.

### Hobbes (v1)

- hobbes - @initial-projects/hobbes
- hobbes in practice - @initial-projects/hazel - the pilot website for the old Hobbes system

Hobbes, as of right now, is basically a code kit that you can download and set up in your project and run manually yourself. I would like for this to be made much easier and use the existing systems as a model for what to expect. As of right now, the system also relies on free services. We either need to lock these in, have alternatives prepared, or fork them and make our own systems so they never depreciate on us. We can't be running our "SaaS" or whatever business model on someone else's work.

### UX Swarm

- ux-swarm - @initial-projects/ux-swarm
- ux-swarm-private - @initial-projects/ux-swarm-private - the version on a hosted web product

I made this UX swarm that does agent testing. I'm not sure how this is going to go long-term or be incorporated, but I do have some simple ideas floating around. I think it would be a cool beta feature if we can have users enter a golden path and we can have agents go and run it for the user, trying to complete the path. We definitely have some issues with authentication and whatnot.

## Long-Term Vision

Hobbes is going to be like an npm package that you install into your application, similar to how `@vercel/analytics` works. You download the package and put the `<Analytics />` component into the project shell, and then you can see the Vercel analytics in your Vercel dashboard.

You should sign up on hobbes.com, and then it will give you instructions on how to install `<Hobbes />` into your project. Hobbes should work with any project that allows you to host the project in a repository. So, I guess Hobbes would also have to operate as a GitHub extension.

Hobbes has two parts. The first part is the analysis. Hobbes runs the full classic legal and accessibility analysis, making sure that the entire website is compliant, follows best practices, is fast, and that all improvements could be made.

Something else I want to incorporate are things like npmcheck.com and `npm audit` and other similar tools. They should adapt for whatever framework the project uses. I don't want any security measures being created because of this.

The `CONTEXT.md`, `MISSION.md`, and `DEVELOPMENT.md` files are broken down into arguments, and those arguments can be filled in on the hobbes.com dashboard. Users should be encouraged to fill them in, but they are ultimately optional. The Markdown files themselves should be audited so they comply with Anthropic's Opus 5.5 instructions or just work better, no matter what. Once they are reevaluated, nothing needless is in there. They are then tiered: the most important ones (if any) will be mandatory; the other ones are optional but encouraged. They can all be found in the user's dashboard.

So, the user can run analyses. We need to figure out how to tier these. Maybe it's once per day, maybe it's just automatic every day so users don't even get the choice to try to run them. But the point is that users see that an audit was run, and they can go and see the audit details, which cover everything from legal, accessibility, best practices, security, speed, and UX improvements (UX improvements can come from the UX Swarm work).

Once the analyses are done, we can explore how we are going to have the bots make the fixes. Maybe a GitHub plugin will do the commits themselves. We need to think about how we are going to break up the changes. I'm thinking something like each bug and each system is broken down into tasks, and the branch is created, and then we basically run the Claude research bug command, Claude fix command, basically the protocol on how to fix the bug from @protocol.md.

Maybe we can block this and only give the user little "cards" of what the problem and initial fix are, and they can see that and try to fix it themselves, or we can have Hobbes do it for them using the PROTOCOL.md process. We keep the PROTOCOL.md and my commands hidden, and we give people simple overviews of the problem and the gist for free. Maybe we give them a set automated analysis or a free one-time analysis and then some simple cards for the biggest issues as the hook, and then, depending on the plan, they can run unlimited analyses and unlimited Hobbes fixes. I'm kind of imagining some system where there's some combination of payment plans for Hobbes analyses, which return a status dashboard and simple cards describing the problem and possible solution (which are kind of designed to be passed off to their agent), and then Hobbes fixes, where Hobbes can group the problems into systems and attack them or attack them individually (maybe even check off the problems and have Hobbes go and solve them). We don't want users to feel trapped using Hobbes to fix their problems, but the message should be that Hobbes understands your codebase better than anyone and is better suited to work in systems, interdependencies, and with training specialized for accessibility, legal, best practices, UX, etc., so it is the best option for you to use and that you can keep your whole development team in one place.

For me personally, I would love it if I could be paid on a monthly retainer from these clients. I have salespeople, I have little human operators helping me out, and then I also offer white-label services for bigger fixes and feature implementations. We need to be cognizant of my personal long-term goals, which I'm going to paste below:

<situation>
I'm 27, living in Oceanside, CA (grew up in Asbury Park, NJ). Rent is $2,600/month for a one-bedroom. I have a solid support system here: older friends, friends my age, and my younger brother.

I'm a creative technologist at a music distribution company, earning $135,000/year. Lately my ideas aren't heard and I'm used as an execution resource. That's fine, but it isn't fulfilling.

I previously ran a creative agency. I got burned by bad hires and bad clients, mostly because every client and every hire was custom.
</situation>

<what_ive_concluded>
- Novel longshot ideas feel fulfilling and like they could pay off big, but in practice they usually do neither.
- Getting to $1M realistically means equity or a business with real margins.
- My best path is likely a productized offer: one repeatable thing, fixed scope, fixed price, sold to a specific niche. No more "tell me your vision." Boring and scalable is fine.
- Personal creative work should stay low-stakes, with no pressure to become a business.
- Other options: move to a job where I shape ideas or get paid more, or keep my job as runway while I build something on the side.
</what_ive_concluded>

<goal_and_constraints>
- "$1M" means: [net worth / annual income / business revenue] by [age or year]
- Time available outside work: [X] hours/week
- Money I can put in: [$X]
- My strongest skills: [e.g., creative coding, interactive web, AV, music-industry knowledge]
- My network: [e.g., label contacts, artist managers, former agency clients]
</goal_and_constraints>

<projects>
1. [Name]: [what it is, who it's for, how it makes money, current stage]
2. [Name]: [same]
3. [Name]: [same]
</projects>

<task>
I want to put all my side energy into one bucket. Do this in order:
1. Evaluate each project against my goal and constraints: who pays, how much, how repeatable it is, whether it avoids the custom-client/custom-hire trap, whether it uses my music-industry edge, and the realistic time to first $10K.
2. Give a verdict for each: pursue, pursue only if fundamentally changed (say exactly how), or drop.
3. If none are worth pursuing as-is or modified, propose 2–3 better ideas based on my experience and position, evaluated the same way.
4. End with one recommendation and the first three concrete steps I should take in the next 30 days.
</task>

<avoid>
- Generic advice that would apply to anyone: "build an audience," "start a newsletter," "follow your passion," "network more."
- Ideas that need a team or custom client work to deliver.
- Softening the verdicts. If a project is a longshot, say so.
</avoid>
