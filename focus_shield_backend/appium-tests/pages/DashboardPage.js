const BasePage = require('./BasePage');

class DashboardPage extends BasePage {
  async waitLoaded() {
    await this.waitForTextContains('Welcome back,', 20000);
  }

  async openFocus() {
    await this.tapText('Focus');
  }

  async openAICoach() {
    await this.tapText('AI Coach');
  }

  async openAnalytics() {
    await this.tapText('Analytics');
  }

  async openProfile() {
    await this.tapText('Profile');
  }

  async openSettings() {
    await this.tapContentDesc('Settings');
  }
}

module.exports = DashboardPage;
