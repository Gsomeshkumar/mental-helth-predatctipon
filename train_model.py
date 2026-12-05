"""Reproducibly train and evaluate the model used by the API."""

import json
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.compose import ColumnTransformer
from sklearn.dummy import DummyRegressor
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import KFold, cross_validate, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

BASE = Path(__file__).resolve().parent
DATA = BASE / "Student Social Media And Mental Health Impact.csv"
MODEL = BASE / "Mental_Health_Education_Model.pkl"
REPORT = BASE / "model_report.json"
SEED = 42
FEATURES = ["Study_Hours", "Age", "Avg_Daily_Usage_Hours", "Daily_Unlocks",
            "Sleep_Hours_Per_Night", "Physical_Activity_Hours", "Stress_Level",
            "Gender", "Country_Grouped", "Most_Used_Platform",
            "Academic_Level", "Purpose_Of_Use"]
NUMERIC, CATEGORICAL = FEATURES[:7], FEATURES[7:]
STRESS = {"Low": 1, "Medium": 2, "High": 3, "Very High": 4}
COUNTRIES = {"Australia", "Canada", "India", "UK", "USA"}


def prepare():
    raw = pd.read_csv(DATA)
    required = (set(FEATURES) - {"Country_Grouped"}) | {"Country", "Mental_Health_Score"}
    if required - set(raw.columns):
        raise ValueError(f"Missing columns: {sorted(required - set(raw.columns))}")
    checks = {"source": DATA.name, "raw_rows": len(raw),
              "duplicates_removed": int(raw.duplicated().sum()),
              "negative_activity_clipped": int((raw.Physical_Activity_Hours < 0).sum()),
              "missing_values": int(raw.isna().sum().sum())}
    df = raw.drop_duplicates().copy()
    unknown = set(df.Stress_Level.dropna()) - set(STRESS)
    if unknown:
        raise ValueError(f"Unknown stress levels: {sorted(unknown)}")
    df["Stress_Level"] = df.Stress_Level.map(STRESS)
    df["Country_Grouped"] = df.Country.where(df.Country.isin(COUNTRIES), "Other")
    df["Physical_Activity_Hours"] = df.Physical_Activity_Hours.clip(lower=0)
    if df[FEATURES + ["Mental_Health_Score"]].isna().any().any():
        raise ValueError("Missing model inputs or target")
    if not np.isfinite(df[NUMERIC + ["Mental_Health_Score"]].to_numpy(dtype=float)).all():
        raise ValueError("Non-finite numeric data")
    checks["clean_rows"] = len(df)
    checks["target_range"] = [float(df.Mental_Health_Score.min()), float(df.Mental_Health_Score.max())]
    return df[FEATURES], df.Mental_Health_Score, checks


def pipeline(regressor):
    preprocess = ColumnTransformer([
        ("numeric", StandardScaler(), NUMERIC),
        ("categorical", OneHotEncoder(handle_unknown="ignore", sparse_output=False), CATEGORICAL),
    ])
    return Pipeline([("preprocessor", preprocess), ("regressor", regressor)])


def main():
    x, y, checks = prepare()
    x_train, x_test, y_train, y_test = train_test_split(
        x, y, test_size=0.2, random_state=SEED, stratify=x.Stress_Level)
    candidates = {
        "baseline_mean": pipeline(DummyRegressor()),
        "ridge": pipeline(Ridge(alpha=10)),
        "random_forest": pipeline(RandomForestRegressor(
            n_estimators=200, min_samples_leaf=3, random_state=SEED, n_jobs=-1)),
        "hist_gradient_boosting": pipeline(HistGradientBoostingRegressor(
            max_iter=200, learning_rate=0.05, l2_regularization=1, random_state=SEED)),
    }
    folds = KFold(n_splits=5, shuffle=True, random_state=SEED)
    cv = {}
    for name, model in candidates.items():
        scores = cross_validate(model, x_train, y_train, cv=folds,
                                scoring={"mae": "neg_mean_absolute_error", "r2": "r2"},
                                error_score="raise")
        cv[name] = {"mae_mean": round(float(-scores["test_mae"].mean()), 4),
                    "mae_std": round(float(scores["test_mae"].std()), 4),
                    "r2_mean": round(float(scores["test_r2"].mean()), 4)}
        print(name, cv[name])
    winner = min(cv, key=lambda name: cv[name]["mae_mean"])
    model = candidates[winner].fit(x_train, y_train)
    pred = model.predict(x_test)
    holdout = {"mae": round(float(mean_absolute_error(y_test, pred)), 4),
               "rmse": round(float(np.sqrt(mean_squared_error(y_test, pred))), 4),
               "r2": round(float(r2_score(y_test, pred)), 4),
               "mean_error": round(float(np.mean(pred - y_test)), 4),
               "absolute_error_p90": round(float(np.quantile(np.abs(pred - y_test), 0.9)), 4)}
    test_details = x_test[["Gender", "Stress_Level"]].copy()
    test_details["absolute_error"] = np.abs(pred - y_test.to_numpy())
    group_errors = {}
    for field in ("Gender", "Stress_Level"):
        group_errors[field] = {
            str(group): {"rows": len(rows), "mae": round(float(rows.absolute_error.mean()), 4)}
            for group, rows in test_details.groupby(field)
        }
    report = {"created_utc": datetime.now(timezone.utc).isoformat(),
              "seed": SEED, "sklearn_version": sklearn.__version__,
              "data_checks": checks, "training_rows": len(x_train),
              "held_out_test_rows": len(x_test), "cv_folds": 5,
              "selection_rule": "lowest training CV mean absolute error",
              "cross_validation": cv, "selected_model": winner,
              "held_out_test": holdout,
              "held_out_group_errors": group_errors,
              "training_score_first_quartile": float(y_train.quantile(0.25)),
              "limitations": ["CSV scores are dataset labels, not clinical diagnoses.",
                              "Performance is internal to this CSV; external validation is needed."]}
    joblib.dump(model, MODEL)
    REPORT.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print("Selected:", winner, "Holdout:", holdout)
    print("Saved:", MODEL.name, REPORT.name)


if __name__ == "__main__":
    main()
