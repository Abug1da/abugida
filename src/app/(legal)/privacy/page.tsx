import type { Metadata } from "next";
import { A, LegalPage, Mail, OPERATOR, Section } from "../legal";

export const metadata: Metadata = { title: "Privacy policy" };

// Keep this true to the code: if what we store, who we share it with, or how long we keep it
// changes, change this page in the same commit.
export default function Page() {
  return (
    <LegalPage title="Privacy policy">
      <p className="leading-relaxed">
        Abugida is a free website for learning Amharic, run by {OPERATOR} (&ldquo;we&rdquo;). We collect as little as we
        can, we don&apos;t sell or share your data, and we don&apos;t use ads, analytics or tracking.
      </p>
      <p className="leading-relaxed">
        Abugida isn&apos;t a registered organization yet. We&apos;re setting one up, and we&apos;ll update this page
        when it exists. Until then, the team running Abugida is responsible for your data, and you can reach us at{" "}
        <Mail />.
      </p>

      <Section title="What we collect">
        <ul>
          <li>
            <strong>Your account:</strong> your email address and your password, which we store only as a secure hash.
            We don&apos;t ask for your name.
          </li>
          <li>
            <strong>Your progress:</strong> which lessons you&apos;ve finished, your test scores, and how you&apos;ve done
            on each letter, so lessons can unlock and review the letters you find hard.
          </li>
          <li>
            <strong>Sign-in records:</strong> while you&apos;re signed in, we keep your IP address and browser type with
            your session, to keep your account secure. We delete them once the session expires (after 7 days without a
            visit).
          </li>
          <li>
            <strong>Abuse protection:</strong> we count requests to our sign-in and account pages per IP address, to stop
            password guessing. Those counts are deleted after a day.
          </li>
          <li>
            <strong>Server logs:</strong> our host records basic request logs (including IP addresses) for a short time
            to keep the site running.
          </li>
        </ul>
        <p>We use this data only to run Abugida and your account, which is the service you sign up for.</p>
      </Section>

      <Section title="Email">
        <p>
          We only email you about your account: to confirm your address when you sign up, to tell you if someone signs
          up with it again, and to reset your password when you ask. No newsletters or marketing. We keep a record of
          when we sent each one for a day, to stop anyone flooding your inbox.
        </p>
      </Section>

      <Section title="Cookies">
        <p>
          We use only the cookies needed to keep you signed in. There are no advertising, analytics or tracking cookies,
          so there&apos;s nothing to opt out of and no cookie banner.
        </p>
      </Section>

      <Section title="Who else handles your data">
        <p>
          These services run parts of Abugida for us. Apart from Turnstile (below), none of them may use your data for
          anything else.
        </p>
        <ul>
          <li>
            <strong>Railway</strong> hosts the website and its database, in the United States.
          </li>
          <li>
            <strong>Cloudflare</strong> runs our domain&apos;s DNS and proxies traffic to the site (handling TLS
            encryption, caching, and DDoS and abuse protection), which means it sees your IP address and basic request
            details in transit. It also serves our lesson audio and stores our database backups (encrypted at rest) in
            R2. Its Turnstile check on our sign-up, login and password reset forms looks at details like your IP address
            and browser type to tell people from bots. Cloudflare also uses those details to make Turnstile better at
            that, as its{" "}
            <A href="https://www.cloudflare.com/turnstile-privacy-policy/">Turnstile privacy notice</A> explains.
          </li>
          <li>
            <strong>Resend</strong> sends our account emails, so it sees your email address and the message, and keeps
            a log of it for up to 30 days.
          </li>
          <li>
            <strong>Google Workspace</strong> hosts our email, so it handles anything you send to us.
          </li>
        </ul>
        <p>
          If you live outside the United States, your data is stored and processed there. Fonts are served from our own
          site, not from Google.
        </p>
      </Section>

      <Section title="How long we keep it">
        <p>
          We keep your account and progress until you delete your account. When you do, they&apos;re deleted right away.
          Copies remain in our nightly backups, which can&apos;t be changed and are deleted after 31 days. We keep
          only a random account ID (no email or other details) for 32 days, so that restoring a backup can&apos;t bring
          a deleted account back. Backups never include sign-in records or IP addresses.
        </p>
      </Section>

      <Section title="Your choices and rights">
        <ul>
          <li>
            <strong>Delete your account</strong> any time from <A href="/account">your account page</A>. If you
            forgot your password, <A href="/forgot-password">reset it</A> first, or email <Mail /> from your
            account&apos;s address and we&apos;ll delete it.
          </li>
          <li>
            <strong>Get a copy, or correct, your data</strong> by emailing <Mail />. We answer within 30 days.
          </li>
          <li>
            If you&apos;re in the EU or UK, you can also object to how we use your data or complain to your data
            protection authority.
          </li>
        </ul>
      </Section>

      <Section title="Children">
        <p>
          You need to be 13 or older to make an account (or older, if your country sets a higher age for this). Younger
          learners are welcome to learn with a parent or guardian, using the parent&apos;s account. If you think a child
          under 13 has made an account, email <Mail /> and we&apos;ll delete it.
        </p>
      </Section>

      <Section title="Changes">
        <p>
          If we change this policy, we&apos;ll update the date at the top. If a change affects how we use your data,
          we&apos;ll tell you on the site before it takes effect.
        </p>
      </Section>

      <Section title="Contact">
        <p>
          Questions or requests: <Mail />.
        </p>
      </Section>
    </LegalPage>
  );
}
