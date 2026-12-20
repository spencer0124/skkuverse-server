import { isAllowedHost, parseAllowedUrl, parseOutboundUrl } from "./outbound-url.util";

const SKKU_DOMAINS = ["skku.edu", "skkumed.ac.kr"] as const;

describe("isAllowedHost", () => {
  it.each(["skku.edu", "www.skku.edu", "nano.skku.edu", "www.skkumed.ac.kr", "WWW.SKKU.EDU", "www.skku.edu."])(
    "allows %s",
    (host) => {
      // Act & Assert
      expect(isAllowedHost(host, SKKU_DOMAINS)).toBe(true);
    },
  );

  it.each(["evilskku.edu", "skku.edu.evil.com", "xskkumed.ac.kr", "example.com", "127.0.0.1", ""])(
    "rejects %s",
    (host) => {
      // Act & Assert
      expect(isAllowedHost(host, SKKU_DOMAINS)).toBe(false);
    },
  );
});

describe("parseAllowedUrl", () => {
  it.each([
    "https://www.skku.edu/_attach/a.pdf",
    "http://bio.skku.edu/board/view?id=1",
    "https://www.skku.edu:443/x",
  ])("accepts %s", (url) => {
    // Act & Assert
    expect(parseAllowedUrl(url, SKKU_DOMAINS)).not.toBeNull();
  });

  it.each([
    "https://evilskku.edu/x",
    "https://www.skku.edu:8080/x",
    "https://user:pw@www.skku.edu/x",
    "http://127.0.0.1:3000/",
    "http://api-2:3000/robots.txt",
    "http://169.254.169.254/",
    "file:///etc/passwd",
    "ftp://www.skku.edu/x",
    "data:text/html,<script>alert(1)</script>",
    "not a url",
  ])("rejects %s", (url) => {
    // Act & Assert
    expect(parseAllowedUrl(url, SKKU_DOMAINS)).toBeNull();
  });
});

describe("parseOutboundUrl", () => {
  it.each(["https://files.example/a.pdf", "http://8.8.8.8/a.pdf", "https://[2001:4860:4860::8888]/a.pdf"])("accepts %s", (url) => {
    // Act & Assert
    expect(parseOutboundUrl(url)).not.toBeNull();
  });

  it.each(["http://127.0.0.1/", "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://169.254.169.254/", "http://0.0.0.0/", "https://files.example:8443/a.pdf", "ftp://files.example/a.pdf"])(
    "rejects %s",
    (url) => {
      // Act & Assert
      expect(parseOutboundUrl(url)).toBeNull();
    },
  );
});
