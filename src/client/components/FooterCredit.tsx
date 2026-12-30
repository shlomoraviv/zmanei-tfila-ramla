export function FooterCredit({ dark }: { dark?: boolean }) {
  return (
    <div className={dark ? 'footer-credit footer-credit-dark' : 'footer-credit'}>
      <span>נבנה ועוצב ע״י</span>
      <a
        href="https://shlomoraviv.github.io/Raviv-Digital/"
        target="_blank"
        rel="noopener noreferrer"
      >
        רביב דיגיטל
      </a>
    </div>
  );
}
