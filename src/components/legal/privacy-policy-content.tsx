import { supportContacts } from "@/lib/contact-info";

const primarySupport = supportContacts[0];

export function PrivacyPolicyContent() {
  return (
    <article
      dir="ltr"
      className="container mx-auto max-w-3xl px-4 py-12 md:py-16"
    >
      <header className="mb-10 space-y-3">
        <p className="text-sm font-medium text-primary">DukaanKhata</p>
        <h1 className="text-3xl font-bold tracking-tight md:text-4xl">
          Privacy Policy
        </h1>
        <p className="text-sm text-muted-foreground">
          Last updated: 21 December 2026
        </p>
        <p className="text-muted-foreground leading-relaxed">
          This Privacy Policy applies to the DukaanKhata website, Progressive
          Web App (PWA), and Android app (package name{" "}
          <span className="font-mono text-sm">app.dukaankhata.twa</span>), all
          available at{" "}
          <a
            href="https://www.dukaankhata.app"
            className="text-primary underline underline-offset-2"
          >
            https://www.dukaankhata.app
          </a>
          . It explains how we collect, use, store, share, and protect
          information when you use DukaanKhata.
        </p>
      </header>

      <div className="space-y-10 text-[15px] leading-relaxed text-foreground [&_h2]:mb-3 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:tracking-tight [&_h3]:mb-2 [&_h3]:mt-5 [&_h3]:text-base [&_h3]:font-semibold [&_p]:text-muted-foreground [&_p]:leading-relaxed [&_li]:text-muted-foreground [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
        <section>
          <h2>1. Who we are</h2>
          <p>
            DukaanKhata is a shop ledger and business management service for
            small businesses. It helps you record sales, purchases, customers
            (parties), stock, payments, and related shop accounts. DukaanKhata
            is operated from the website and apps listed above.
          </p>
          <p className="mt-3">
            For privacy questions or requests, contact us on WhatsApp at{" "}
            <a
              href={primarySupport.href}
              className="text-primary underline underline-offset-2"
            >
              {primarySupport.display}
            </a>{" "}
            ({primarySupport.name}).
          </p>
        </section>

        <section>
          <h2>2. Information we collect</h2>
          <p>
            We collect information that you provide, information created while
            you use the service, and limited technical and device information
            needed to run the app. We do not require access to your device
            contacts, camera, microphone, or precise GPS location.
          </p>

          <h3>Account and profile</h3>
          <ul>
            <li>Full name</li>
            <li>Email address</li>
            <li>Phone / WhatsApp number and country code</li>
            <li>Password (stored in hashed form, not as plain text)</li>
            <li>Shop or workspace name and related shop settings</li>
            <li>Language preference</li>
            <li>
              One-time passwords (OTPs) and password-reset tokens used to verify
              your email or restore access
            </li>
          </ul>

          <h3>Business data you enter</h3>
          <p>
            You control the business records stored in your shop workspace.
            Depending on the features you use, this may include:
          </p>
          <ul>
            <li>
              Customer and supplier (party) names, phone numbers, addresses,
              notes, and outstanding balances
            </li>
            <li>
              Product catalogues, stock quantities, costs, prices, and
              adjustments
            </li>
            <li>
              Sale Invoices, quotations, counter sales, sale returns, purchase bills,
              and purchase returns
            </li>
            <li>Payments in and out, expenses, and bank account records</li>
            <li>
              Staff accounts, roles, and permissions if you invite team members
            </li>
            <li>
              Imported spreadsheets (for example Excel files of customers or
              products)
            </li>
            <li>
              Waitlist or support form details such as name, WhatsApp number,
              company name, address, and business category
            </li>
          </ul>
          <p className="mt-3">
            If you store financial details (for example bank account labels or
            payment notes), those records are treated as part of your shop data.
            DukaanKhata does not currently process card payments inside the app.
            Subscription fees are arranged outside the app (for example via
            local payment instructions and WhatsApp confirmation).
          </p>

          <h3>WhatsApp features (optional)</h3>
          <p>
            If you enable WhatsApp integration, campaigns, or payment reminders,
            we process the phone numbers and message content you choose to send
            so that messages can be delivered to your customers. Session and
            delivery logs needed to operate that feature may also be stored.
          </p>

          <h3>In-app AI assistant (optional)</h3>
          <p>
            If you use Dukaan Chat AI, your prompt and the business context
            needed to answer it (for example customer, product, or payment
            records relevant to the request) are sent to our AI provider so the
            assistant can reply. Do not enter information in chat that you do
            not want processed for this purpose.
          </p>

          <h3>Device, app, and technical data</h3>
          <ul>
            <li>
              IP address, approximate location derived from IP, browser type,
              operating system, device type, language, and referring URL
            </li>
            <li>
              App version, pages or screens viewed, feature usage, and
              timestamps
            </li>
            <li>
              Cookies, local storage, and similar identifiers used for login
              sessions, language, and analytics
            </li>
            <li>
              Offline copies of your shop data stored on the device (IndexedDB)
              so the app can work without a network connection, then sync when
              you are online
            </li>
            <li>
              Performance and diagnostic data (for example page load timing via
              Vercel Speed Insights)
            </li>
            <li>
              On Android, notification permission if you allow alerts. The
              Android app is a Trusted Web Activity that opens the same
              DukaanKhata website inside Chrome; it does not add separate
              access to contacts, camera, or location.
            </li>
          </ul>
        </section>

        <section>
          <h2>3. How we use information</h2>
          <p>We use the information above to:</p>
          <ul>
            <li>Create and authenticate your account and keep you signed in</li>
            <li>
              Provide shop ledgers, sale invoices, reports, staff access, sync, and
              other product features
            </li>
            <li>
              Store and sync your workspace data across devices you sign in on
            </li>
            <li>
              Send OTPs, password-reset emails, and service messages you request
            </li>
            <li>
              Deliver WhatsApp reminders or campaigns that you initiate
            </li>
            <li>Provide the optional AI assistant</li>
            <li>
              Measure how the website and app are used, improve reliability, and
              fix bugs
            </li>
            <li>
              Measure marketing performance (including ads that brought you to
              DukaanKhata)
            </li>
            <li>
              Prevent abuse, enforce our terms, and protect the service and
              other users
            </li>
            <li>Respond to support requests and legal obligations</li>
          </ul>
        </section>

        <section>
          <h2>4. How we share information</h2>
          <p>
            We do not sell your shop ledgers. We share information only as
            described below, with the types of parties needed to operate
            DukaanKhata.
          </p>
          <ul>
            <li>
              <strong className="text-foreground">Hosting and infrastructure.</strong>{" "}
              The website and app are hosted on cloud infrastructure (including
              Vercel). Shop and account data are stored in a cloud database
              (MongoDB Atlas).
            </li>
            <li>
              <strong className="text-foreground">Analytics and advertising measurement.</strong>{" "}
              We use Google Analytics, Google Tag Manager, and Meta (Facebook)
              Pixel. These providers may collect device identifiers, IP address,
              pages viewed, and similar usage data, and — when you are signed
              in — limited account identifiers such as a user ID or email used
              to understand authenticated usage. Their processing is also
              governed by their own privacy policies.
            </li>
            <li>
              <strong className="text-foreground">AI processing.</strong> Chat
              prompts and related business context may be processed by our AI
              routing provider (OpenRouter) and the underlying model provider
              (for example OpenAI) solely to generate a response.
            </li>
            <li>
              <strong className="text-foreground">Messaging.</strong> WhatsApp
              messages you send through the product are transmitted via WhatsApp
              / Meta to the recipient numbers you select.
            </li>
            <li>
              <strong className="text-foreground">Email delivery.</strong>{" "}
              Transactional email (verification and password reset) is sent
              through our email delivery provider.
            </li>
            <li>
              <strong className="text-foreground">Staff and invited users.</strong>{" "}
              People you add to a shop can see the workspace data allowed by
              their role.
            </li>
            <li>
              <strong className="text-foreground">Legal and safety.</strong> We
              may disclose information if required by law, regulation, legal
              process, or to protect DukaanKhata, our users, or the public.
            </li>
            <li>
              <strong className="text-foreground">Business transfers.</strong> If
              DukaanKhata is involved in a merger, acquisition, or asset sale,
              information may be transferred as part of that transaction, with
              notice where required.
            </li>
          </ul>
          <p className="mt-3">
            We do not share your customer lists or sale invoices with unrelated
            advertisers for their independent marketing. Analytics and ad
            measurement tools described above may still receive technical and
            usage data as part of how those tools work.
          </p>
        </section>

        <section>
          <h2>5. Cookies and similar technologies</h2>
          <p>
            We use cookies and similar storage on your browser or device to:
          </p>
          <ul>
            <li>Keep you logged in (session cookies)</li>
            <li>Remember language and app preferences</li>
            <li>
              Understand traffic and feature use (Google Analytics / Tag
              Manager)
            </li>
            <li>
              Measure ads and visits (Meta Pixel)
            </li>
          </ul>
          <p className="mt-3">
            You can block or delete cookies in your browser settings. Doing so
            may prevent login or other features from working. Advertising and
            analytics partners may also set their own cookies.
          </p>
        </section>

        <section>
          <h2>6. Data stored on your device</h2>
          <p>
            DukaanKhata is designed to work offline. After you sign in, a copy
            of your shop data may be stored locally on that device so you can
            keep working without internet. That local copy is then synced to
            our servers when a connection is available.
          </p>
          <p className="mt-3">
            Anyone with access to the signed-in device may be able to see that
            local data. Sign out and/or clear site data if you use a shared
            device. Uninstalling the Android app or clearing site storage
            removes the on-device copy; it does not by itself delete the account
            stored on our servers.
          </p>
        </section>

        <section>
          <h2>7. Retention</h2>
          <p>
            We keep account and shop data while your account is active and as
            needed to provide the service. If you delete your account in
            Settings, we delete or de-identify associated personal and shop data
            from our production systems, except where we must retain limited
            records (for example to complete a support request, prevent fraud,
            or meet a legal obligation). Backups may take a limited additional
            period to expire.
          </p>
          <p className="mt-3">
            Analytics data is retained according to the settings of those
            providers. Local device copies remain until you sign out, clear
            storage, or uninstall the app.
          </p>
        </section>

        <section>
          <h2>8. Security</h2>
          <p>
            We use HTTPS, hashed passwords, and workspace-level access controls.
            No method of transmission or storage is 100% secure. You are
            responsible for choosing a strong password, keeping it confidential,
            and controlling who you invite to your shop.
          </p>
        </section>

        <section>
          <h2>9. Your choices and rights</h2>
          <p>Depending on where you live, you may have rights to:</p>
          <ul>
            <li>Access the personal data we hold about you</li>
            <li>Correct inaccurate profile information</li>
            <li>Delete your account and associated data</li>
            <li>Export or obtain a copy of your shop records</li>
            <li>Object to or restrict certain processing, including analytics</li>
          </ul>
          <p className="mt-3">
            You can update your name and password, and delete your account, in{" "}
            <strong className="text-foreground">Settings</strong> inside the app.
            For other requests, contact us on WhatsApp using the number in
            Section 1. We may need to verify that the request comes from the
            account holder.
          </p>
        </section>

        <section>
          <h2>10. Children</h2>
          <p>
            DukaanKhata is a business tool. It is not directed at children, and
            we do not knowingly collect personal information from children under
            13 (or under 16 where a higher age applies). If you believe a child
            has created an account, contact us and we will delete it.
          </p>
        </section>

        <section>
          <h2>11. International processing</h2>
          <p>
            DukaanKhata is used primarily by businesses in South Asia, but our
            hosting, database, analytics, and AI providers may process data in
            other countries. By using the service you understand that your
            information may be transferred to and stored on servers outside your
            country, including where privacy laws may differ.
          </p>
        </section>

        <section>
          <h2>12. Changes to this policy</h2>
          <p>
            We may update this Privacy Policy from time to time. The “Last
            updated” date at the top will change when we do. Continued use of
            DukaanKhata after an update means you accept the revised policy.
            Material changes will be posted on this page.
          </p>
        </section>

        <section>
          <h2>13. Contact</h2>
          <p>
            Privacy requests and questions: WhatsApp{" "}
            <a
              href={primarySupport.href}
              className="text-primary underline underline-offset-2"
            >
              {primarySupport.display}
            </a>
            .
          </p>
          <p className="mt-3">
            Website:{" "}
            <a
              href="https://www.dukaankhata.app"
              className="text-primary underline underline-offset-2"
            >
              https://www.dukaankhata.app
            </a>
          </p>
          <p className="mt-3">
            Android package:{" "}
            <span className="font-mono text-sm text-foreground">
              app.dukaankhata.twa
            </span>
          </p>
        </section>
      </div>
    </article>
  );
}
