const BasePage = require('./BasePage');

class AnalyticsPage extends BasePage {
  async waitLoaded() {
    await this.waitForText('AI INSIGHTS & RANKINGS', 15000);
  }

  async waitForPredictionAndLeaderboard(timeout = 20000) {
    await this.waitForTextContains('Risk:', timeout);
    await this.waitForText('Global Focus Leaderboard', timeout);
  }

  async goBack() {
    await this.tapContentDesc('Back');
  }
}

module.exports = AnalyticsPage;
