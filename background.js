// Sets the toolbar badge (score + colour) for each tab, from the content script's messages.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== 'uqs:badge' || !sender.tab) return;
  const tabId = sender.tab.id;
  chrome.action.setBadgeText({ tabId, text: msg.text || '' });
  if (msg.text) chrome.action.setBadgeBackgroundColor({ tabId, color: msg.color });
});
