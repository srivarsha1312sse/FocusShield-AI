const BasePage = require('./BasePage');

class OnboardingPage extends BasePage {
  async waitLoaded() {
    await this.waitForText('Deep Work Productivity', 20000);
  }

  async advanceOrSkip(useContinue = true) {
    if (useContinue) {
      await this.tapText('Continue >');
      await this.waitForText('AI Distraction Blocking', 5000);
      await this.tapText('Continue >');
      await this.waitForTextContains('Smart Productivity', 5000);
      await this.tapText('Continue >');
      await this.waitForText('Cross-Platform Ecosystem', 5000);
      await this.tapText('Get Started >');
    } else {
      await this.tapText('Skip');
    }
  }
}

module.exports = OnboardingPage;
