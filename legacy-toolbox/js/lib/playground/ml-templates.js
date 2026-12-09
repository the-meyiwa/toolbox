const readme = `# Machine learning in Toolbox

Press Run on pipeline.py, or run \`ml pipeline.py\` in the terminal.
Python, NumPy and scikit-learn run in a browser worker. The first run downloads
runtime packages from the Pyodide CDN; your dataset and training stay on your device.
The Pipeline tab shows real stages, training progress and metrics from your code.

## Build your own pipeline

\`\`\`python
from toolbox_pipeline import stage, metric, progress
with stage("Train"):
    for epoch in range(20):
        # train your model here
        progress(epoch + 1, 20, f"Epoch {epoch + 1}")
        metric("Loss", measured_loss)
\`\`\`

Add files with the explorer's Upload command. CSV data can be read with pandas.read_csv.
Keep initial experiments small: one PHP/ML job runs at a time per workspace,
workspace input is limited to 32 MB / 2000 files, and ML stops after five minutes.
Stop or Ctrl+C terminates the worker. Restarting preserves your workspace files.

Packages must support Pyodide or provide pure Python wheels. CUDA, native GPU
training and standard TensorFlow/PyTorch wheels are not supported by this runtime.
Models and metrics are saved to results/ and can be downloaded from the explorer.
`;
const common = `from toolbox_pipeline import stage, metric, progress
import json
from pathlib import Path
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler
`;
export const ML_TEMPLATES = {
  'ml-classification': {
    name:'Machine Learning · Classification', description:'Train an iris classifier locally, follow the live pipeline, and export a model.',icon:'ml',open:'pipeline.py',
    files:()=>({
      'toolbox-ml.json':JSON.stringify({version:1,entry:'pipeline.py',task:'classification',stages:['Load data','Split and prepare','Train classifier','Evaluate','Export results']},null,2),
      'README.md':readme,
      'pipeline.py':common+`from sklearn.datasets import load_iris
from sklearn.linear_model import SGDClassifier
from sklearn.metrics import accuracy_score, confusion_matrix

with stage("Load data"):
    data = load_iris()
    X, y = data.data, data.target
    metric("Samples", len(y))
    print(f"Loaded {len(y)} flowers with {X.shape[1]} features")

with stage("Split and prepare"):
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.25, stratify=y, random_state=42)
    scaler = StandardScaler()
    X_train = scaler.fit_transform(X_train)
    X_test = scaler.transform(X_test)  # never fit on held-out data

with stage("Train classifier"):
    model = SGDClassifier(loss="log_loss", random_state=42, learning_rate="constant", eta0=0.03)
    epochs = 30
    for epoch in range(epochs):
        model.partial_fit(X_train, y_train, classes=np.unique(y_train))
        metric("Training accuracy", accuracy_score(y_train, model.predict(X_train)))
        progress(epoch + 1, epochs, f"Epoch {epoch + 1} of {epochs}")

with stage("Evaluate"):
    predictions = model.predict(X_test)
    accuracy = float(accuracy_score(y_test, predictions))
    metric("Test accuracy", accuracy)
    print(f"Held-out accuracy: {accuracy:.1%}")
    print("Confusion matrix:")
    print(confusion_matrix(y_test, predictions))

with stage("Export results"):
    Path("results").mkdir(exist_ok=True)
    result = {"task":"classification", "accuracy":accuracy,
              "classes":data.target_names.tolist(), "features":data.feature_names,
              "coefficients":model.coef_.tolist(), "intercept":model.intercept_.tolist(),
              "scaler_mean":scaler.mean_.tolist(), "scaler_scale":scaler.scale_.tolist()}
    Path("results/model.json").write_text(json.dumps(result, indent=2))
    print("Saved results/model.json")
`,
    }),
  },
  'ml-regression': {
    name:'Machine Learning · Regression', description:'Predict a numerical target with live error metrics and a reproducible local model.',icon:'ml',open:'pipeline.py',
    files:()=>({
      'toolbox-ml.json':JSON.stringify({version:1,entry:'pipeline.py',task:'regression',stages:['Load data','Split and prepare','Train regressor','Evaluate','Export results']},null,2),
      'README.md':readme,
      'pipeline.py':common+`from sklearn.datasets import make_regression
from sklearn.linear_model import SGDRegressor
from sklearn.metrics import mean_squared_error, r2_score

with stage("Load data"):
    X, y = make_regression(n_samples=400, n_features=6, noise=10, random_state=42)
    metric("Samples", len(y))
    print("Created a reproducible synthetic dataset")

with stage("Split and prepare"):
    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.25, random_state=42)
    scaler = StandardScaler()
    X_train = scaler.fit_transform(X_train)
    X_test = scaler.transform(X_test)

with stage("Train regressor"):
    model = SGDRegressor(random_state=42)
    epochs = 40
    for epoch in range(epochs):
        model.partial_fit(X_train, y_train)
        rmse = float(np.sqrt(mean_squared_error(y_train, model.predict(X_train))))
        metric("Training RMSE", rmse)
        progress(epoch + 1, epochs, f"Epoch {epoch + 1} of {epochs}")

with stage("Evaluate"):
    predicted = model.predict(X_test)
    rmse = float(np.sqrt(mean_squared_error(y_test, predicted)))
    score = float(r2_score(y_test, predicted))
    metric("Test RMSE", rmse)
    metric("R squared", score)
    print(f"Held-out RMSE: {rmse:.2f} | R squared: {score:.3f}")

with stage("Export results"):
    Path("results").mkdir(exist_ok=True)
    result = {"task":"regression", "rmse":rmse, "r2":score,
              "coefficients":model.coef_.tolist(), "intercept":model.intercept_.tolist(),
              "scaler_mean":scaler.mean_.tolist(), "scaler_scale":scaler.scale_.tolist()}
    Path("results/model.json").write_text(json.dumps(result, indent=2))
    print("Saved results/model.json")
`,
    }),
  },
};
