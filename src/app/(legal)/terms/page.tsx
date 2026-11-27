import type { Metadata } from "next";
import { A, GOVERNING_LAW, LegalPage, Mail, OPERATOR, Section } from "../legal";

export const metadata: Metadata = { title: "Terms" };

export default function Page() {
  return (
    <LegalPage title="Terms">
      <p className="leading-relaxed">
        These terms cover your use of Abugida (theabugida.org), a free website for learning Amharic run by {OPERATOR}{" "}
        (&ldquo;we&rdquo;). By making an account or using the site, you agree to them. How we handle your data is in
        the <A href="/privacy">privacy policy</A>.
      </p>

      <Section title="Who can use Abugida">
        <p>
          You need to be 13 or older to make an account, or older if your country sets a higher age for using online
          services on your own (up to 16 in some EU countries). Younger learners can learn with a parent or guardian,
          using the parent&apos;s account.
        </p>
      </Section>

      <Section title="Your account">
        <ul>
          <li>Keep your password to yourself. You&apos;re responsible for what happens on your account.</li>
          <li>
            One person per account (a parent learning with a younger child is fine), and use your own email
            address.
          </li>
          <li>
            You can delete your account at any time from <A href="/account">your account page</A>.
          </li>
        </ul>
      </Section>

      <Section title="Fair use">
        <p>Please don&apos;t:</p>
        <ul>
          <li>try to break into accounts, the site or its servers, or get around its limits;</li>
          <li>overload the site, or scrape or copy it with automated tools;</li>
          <li>use Abugida to break the law or to harm anyone.</li>
        </ul>
        <p>We may suspend or delete accounts that do these things.</p>
      </Section>

      <Section title="Our content">
        <p>
          The lessons, audio, video and design belong to Abugida or to the people who made them for us. You&apos;re
          welcome to use them to learn, including with your family or class. Please don&apos;t republish or sell them
          without asking us first.
        </p>
      </Section>

      <Section title="It's free, and provided as is">
        <p>
          Abugida is free, and we offer it as is. We work to keep the lessons accurate and the site running, but we
          can&apos;t promise it will always be available, error-free, or right for your needs, and we may change or stop
          any part of it. To the fullest extent the law allows, we aren&apos;t liable for any indirect or consequential
          loss from using Abugida, and our total liability to you is limited to US$50. Nothing here limits rights you
          have under consumer law that can&apos;t be waived.
        </p>
      </Section>

      <Section title="Changes">
        <p>
          We may update these terms. We&apos;ll change the date at the top, and tell you on the site before a big change
          takes effect. If you keep using Abugida after that, the new terms apply.
        </p>
      </Section>

      <Section title="Law">
        <p>These terms are governed by the laws of {GOVERNING_LAW}.</p>
      </Section>

      <Section title="Contact">
        <p>
          Questions: <Mail />.
        </p>
      </Section>
    </LegalPage>
  );
}
