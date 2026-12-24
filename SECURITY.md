# 安全与隐私 · Security and privacy

[首页](README.md) · [English](README.en.md) · [配置](docs/engineering.md) · [Deployment](deploy/README.md)

## 报告问题

有关访问控制、数据泄露或意外消耗的报告，请通过已有的私密联系渠道告知仓库维护者。仓库提供私密漏洞报告入口时，也可在 Security 中使用。没有私密入口时，请先仅请求建立联系，不要在公开 Issue 或拉取请求中贴细节。附上受影响的版本、影响范围和使用虚构数据的最小复现。

请勿发送密钥、Cookie、授权头、账本、平台任务编号、个人记录或真实回执。发现凭据暴露时，先通过提供方控制台撤销或更换凭据，再清理副本。不要依靠删除一条提交来恢复凭据安全。

## Deployment boundaries

Use an established private channel to contact the maintainer. If private vulnerability reporting is available under Security, you can use it. If you cannot find a private channel, ask for one without disclosing details. Provide the version, impact and a minimal reproduction with synthetic inputs.

Keep secrets, cookies, provider identifiers, ledgers, private drafts and raw receipts out of reports. Revoke exposed credentials with the provider. Removing a commit does not invalidate an exposed key.

- Local development binds to loopback. Use the dedicated public configuration for a shared site. Store server credentials and the state directory outside the web root and repository.
- A personal key is sent by the browser to the selected provider. Verify the endpoint before entering it. Do not include confidential material in prompts or sample files.
- Review resource quotas before enabling shared access. Application limits and an upstream free label cannot guarantee a billing ceiling.
- Test with local fixtures, keep real device submissions separate and never probe other users' jobs.
