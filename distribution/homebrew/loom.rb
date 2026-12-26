# Homebrew formula template for the standalone Loom CLI.
# Requires Node.js >= 20 LTS (Loom CLI is distributed as a zero-dependency Node ESM bundle).
# Update `url` and `sha256` from the GitHub Release `SHA256SUMS.txt` on each `loom-v*` release.
class Loom < Formula
  desc "Compiler, formatter, test runner, and package manager for the Loom programming language"
  homepage "https://tlbox.app/registry"
  url "https://github.com/the-meyiwa/toolbox/releases/download/loom-v0.7.0/madselkie-loom-0.7.0.tgz"
  sha256 "216d4874d1eadadf6f3cef1be743875ff3e56dfa29e39ebb23ac163272a4afc4"
  license "MIT"

  depends_on "node@22"

  def install
    system "npm", "install", *std_npm_args
    bin.install_symlink Dir["#{libexec}/bin/*"]
  end

  test do
    assert_match "loom 0.7.0", shell_output("#{bin}/loom --version")
  end
end
